import Matter from 'matter-js';
import { playSE, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable } from './cutout.js';

const WORLD_CENTER_X = 360;
const PEDESTAL_TOP_Y = 560;
const LAVA_Y = 648;
const FALL_OUT_Y = 678;
const FIXED_DT = 16.666;
const SUB_STEPS = 4; // 4倍サブステップで貫通・めり込み・謎跳ねを徹底排除
const PX_PER_METER = 68;
const ROT_STEP_RAD = Math.PI / 4; // 本家どうぶつタワーバトル準拠の45°刻み（8方向）
const BASE_SPRITE_SIZE = 112; // 画面上での基準キャラサイズ（112x112px）

// キャラごとのピクセル一致シルエット矩形分割キャッシュ（高速・ゼロめり込み！）
const colliderCache = new WeakMap();

/**
 * 実際に描画される切り抜き画像から「見た目と1〜2px以内で完全一致する」
 * 凸矩形群（水平ランレングス＋縦結合）を自動抽出する！
 * - poly-decompの凹ポリゴン崩れ・細長三角形の爆発を完全回避
 * - 脇の下・股・手足の凹凸がそのまま残り、本家のような「引っ掛け」「崖掴まり」が成立！
 */
function extractSilhouetteBoxes(drawable) {
  if (!drawable) return null;
  const cached = colliderCache.get(drawable);
  if (cached) return cached;

  const sw = drawable.naturalWidth || drawable.width || 0;
  const sh = drawable.naturalHeight || drawable.height || 0;
  if (sw <= 0 || sh <= 0) return null;

  const GRID = 28; // 28x28グリッド（112px表示で1セル=4pxの高精細精度）
  const cv = document.createElement('canvas');
  cv.width = GRID;
  cv.height = GRID;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, GRID, GRID);
  c.drawImage(drawable, 0, 0, GRID, GRID);
  const data = c.getImageData(0, 0, GRID, GRID).data;
  cv.width = 0;
  cv.height = 0;

  // 各行の連続する不透明セルを水平ランへまとめる
  const rowRuns = [];
  let solidCount = 0;
  for (let y = 0; y < GRID; y++) {
    const runs = [];
    let x = 0;
    while (x < GRID) {
      const a = data[(y * GRID + x) * 4 + 3];
      if (a > 55) {
        const start = x;
        while (x < GRID && data[(y * GRID + x) * 4 + 3] > 55) {
          solidCount++;
          x++;
        }
        runs.push({ x0: start, x1: x, y0: y, y1: y + 1 });
      } else {
        x++;
      }
    }
    rowRuns.push(runs);
  }

  if (solidCount < 6) return null;

  // 上下で同じ横範囲 [x0, x1] を持つランを縦方向へ結合してパーツ数を最小化
  const active = [];
  const merged = [];
  for (let y = 0; y < GRID; y++) {
    const nextActive = [];
    for (const run of rowRuns[y]) {
      const matchIdx = active.findIndex((r) => r.x0 === run.x0 && r.x1 === run.x1 && r.y1 === run.y0);
      if (matchIdx >= 0) {
        active[matchIdx].y1 = run.y1;
        nextActive.push(active[matchIdx]);
        active.splice(matchIdx, 1);
      } else {
        nextActive.push(run);
      }
    }
    for (const done of active) merged.push(done);
    active.length = 0;
    for (const na of nextActive) active.push(na);
  }
  for (const done of active) merged.push(done);

  // [-0.5, +0.5] の正規化スプライト座標（中心=0,0）へ変換
  const boxes = merged.map((r) => ({
    cx: ((r.x0 + r.x1) * 0.5) / GRID - 0.5,
    cy: ((r.y0 + r.y1) * 0.5) / GRID - 0.5,
    w: (r.x1 - r.x0) / GRID,
    h: (r.y1 - r.y0) / GRID
  }));

  colliderCache.set(drawable, boxes);
  return boxes;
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

    // ルール設定（デフォルトは本家どうぶつタワーバトル準拠：標準台座 / デッキランダム / 無風 / 10秒）
    const st = opts.bridgeStage;
    this.stageMode = (st === 'narrow' || st === 'seesaw') ? st : 'standard';
    this.charPoolMode = opts.bridgeCharPool === 'fixed' ? 'fixed' : 'random';
    const sz = opts.bridgeSizeMode;
    this.sizeMode = (sz === 'mini' || sz === 'big') ? sz : 'normal';
    this.sizeScale = this.sizeMode === 'mini' ? 0.78 : (this.sizeMode === 'big' ? 1.28 : 1.0);
    const wm = opts.bridgeWindMode;
    this.windMode = (wm === 'always' || wm === 'late') ? wm : 'off';
    this.turnTimeLimitSec = (opts.bridgeTurnSec === 15 || opts.bridgeTurnSec === 0) ? opts.bridgeTurnSec : 10;
    this.bestStackCount = Math.max(0, Number(opts.bestStackCount) || 0);

    this.rosterPool = (Array.isArray(opts.rosterPool) && opts.rosterPool.length > 0)
      ? opts.rosterPool.slice()
      : [p1Fighter, p2Fighter].filter(Boolean);
    this.deckBag = [];
    this.lastPickedId = null;

    this.readyLocked = true;
    this.finished = false;
    this.turnOwner = 'p1';
    this.waitingSettle = false;
    this.settleTimer = 0;
    this.calmFrames = 0;
    this.lastDropper = 'p1';
    this.turnStartAt = 0;
    this.lastTickSec = -1;
    this.turnCutin = null;

    // 投下位置・角度・現在待機中の人間
    this.cursorX = WORLD_CENTER_X;
    this.cursorAngle = 0;
    this.currentDropFighter = this.pickNextDropFighter('p1');
    this.rotateFlashAt = 0;

    // カメラ追従（タワーが高くなると上空へ滑らかスクロール！）
    this.cameraY = 0;
    this.peakHeightM = 0;
    this.bestRecordBeaten = false;

    // 物理・演出ステート
    this.stackedHumans = [];
    this.popups = [];
    this.particles = [];
    this.windStreaks = [];
    this.shake = 0;
    this.wobbleDanger = false;
    this.hadDangerDuringSettle = false;

    // 風ステート（無風時は常に0）
    this.windDir = Math.random() < 0.5 ? 1 : -1;
    this.windStrength = 0;
    this.targetWindStrength = 0;

    this.cpuTimer = null;
    this.finishTimer = null;
    this.cheerTimer = null;

    // ドラッグ＆タップ誤爆防止用ポインタ状態
    this.pointerActive = false;
    this.pointerId = null;
    this.pointerDownX = 0;
    this.pointerDownY = 0;
    this.pointerDownAt = 0;
    this.pointerStartCursorX = WORLD_CENTER_X;
    this.pointerMoved = false;

    // Matter.js 高精度剛体ソルバー（着地時の変な跳ね・めり込み・微小振動を徹底排除）
    Matter.Resolver._restingThresh = 1.5;
    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 0.56 },
      positionIterations: 14,
      velocityIterations: 10,
      constraintIterations: 4
    });
    this.setupPedestal();
    this.bindCollisionEvents();
    this.bindInput();
  }

  setupPedestal() {
    this.pedestalWidth = this.stageMode === 'narrow' ? 178 : (this.stageMode === 'seesaw' ? 286 : 276);
    this.pedestalHeight = this.stageMode === 'seesaw' ? 28 : 34;
    const pedCenterY = PEDESTAL_TOP_Y + this.pedestalHeight / 2;

    if (this.stageMode === 'seesaw') {
      this.pedestal = Matter.Bodies.rectangle(WORLD_CENTER_X, pedCenterY, this.pedestalWidth, this.pedestalHeight, {
        isStatic: false,
        friction: 0.85,
        frictionStatic: 1.2,
        restitution: 0.0,
        slop: 0.008,
        frictionAir: 0.045,
        density: 0.0046,
        label: 'pedestal'
      });
      this.seesawPivot = Matter.Constraint.create({
        pointA: { x: WORLD_CENTER_X, y: pedCenterY },
        bodyB: this.pedestal,
        pointB: { x: 0, y: 0 },
        stiffness: 1,
        length: 0
      });
      Matter.Composite.add(this.engine.world, [this.pedestal, this.seesawPivot]);
    } else {
      this.pedestal = Matter.Bodies.rectangle(WORLD_CENTER_X, pedCenterY, this.pedestalWidth, this.pedestalHeight, {
        isStatic: true,
        friction: 0.85,
        frictionStatic: 1.2,
        restitution: 0.0,
        slop: 0.008,
        label: 'pedestal'
      });
      this.seesawPivot = null;
      Matter.Composite.add(this.engine.world, [this.pedestal]);
    }
  }

  bindCollisionEvents() {
    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      const now = performance.now();
      for (const pair of ev.pairs) {
        const rootA = pair.bodyA.parent || pair.bodyA;
        const rootB = pair.bodyB.parent || pair.bodyB;
        const hits = [];
        if (rootA.isTowerHuman) hits.push(rootA);
        if (rootB.isTowerHuman && rootB !== rootA) hits.push(rootB);

        for (const hum of hits) {
          // 着地時の不自然な上向き跳ね返り（ポップコーンバウンド）を即座に抑制！
          if (hum.velocity.y < -0.35) {
            Matter.Body.setVelocity(hum, {
              x: hum.velocity.x * 0.78,
              y: Math.max(-0.12, hum.velocity.y * 0.12)
            });
          }
          if (!hum.landedOnce) {
            hum.landedOnce = true;
            hum.landedAt = now;
            playSE('glue', 0.72);
            this.shake = Math.max(this.shake, 2.2);
            const bottomY = hum.bounds ? hum.bounds.max.y : (hum.position.y + 32 * this.sizeScale);
            this.spawnDustBurst(hum.position.x, bottomY, 'rgba(255,255,255,0.88)', 6);
          }
        }
      }
    });
  }

  pickNextDropFighter(ownerLabel) {
    if (this.charPoolMode === 'fixed' || this.rosterPool.length <= 1) {
      return ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter;
    }
    if (this.deckBag.length === 0) {
      this.deckBag = this.rosterPool.slice();
      for (let i = this.deckBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.deckBag[i];
        this.deckBag[i] = this.deckBag[j];
        this.deckBag[j] = tmp;
      }
      if (this.deckBag.length > 1 && this.deckBag[0]?.id === this.lastPickedId) {
        const first = this.deckBag.shift();
        this.deckBag.push(first);
      }
    }
    const picked = this.deckBag.shift() || (ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter);
    this.lastPickedId = picked?.id || null;
    return picked;
  }

  getCursorBounds() {
    const pad = Math.max(125, this.pedestalWidth * 0.5 + 88);
    return {
      minX: Math.max(96, WORLD_CENTER_X - pad),
      maxX: Math.min(624, WORLD_CENTER_X + pad)
    };
  }

  canIControlNow() {
    if (this.readyLocked || this.finished || this.waitingSettle) return false;
    if (this.isLocal2P) return true;
    if (this.isOnline) return this.turnOwner === this.myLabel;
    return this.turnOwner === 'p1';
  }

  rotateLeft() {
    if (!this.canIControlNow()) return;
    this.cursorAngle -= ROT_STEP_RAD;
    this.rotateFlashAt = performance.now();
    playSE('cursor', 0.68);
  }

  rotateRight() {
    if (!this.canIControlNow()) return;
    this.cursorAngle += ROT_STEP_RAD;
    this.rotateFlashAt = performance.now();
    playSE('cursor', 0.68);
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
    this.spawnTowerHuman(this.cursorX, this.cursorAngle, owner, this.currentDropFighter);
    if (this.isOnline) {
      this.net.send({ kind: 'tower_drop', x: this.cursorX, angle: this.cursorAngle, owner });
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
    const hudTopY = isCompact ? 38 : 10;
    const hudH = isCompact ? 50 : 52;
    const subHudH = 28;
    const hudSafeBottomPx = hudTopY + hudH + subHudH + 10;

    // PCは縦幅基準で広くパノラマ表示、スマホ縦画面は横幅520pxをフルに使って縦の視界を大きく確保！
    const scale = isCompact
      ? Math.min(cssW / 520, cssH / 700)
      : Math.min(cssH / 730, cssW / 680);

    const originX = cssW / 2 - WORLD_CENTER_X * scale;
    const bottomWaterMargin = isCompact ? 46 : 42;
    const originY = cssH - bottomWaterMargin - LAVA_Y * scale;

    return {
      cssW,
      cssH,
      dpr,
      isCompact,
      scale,
      originX,
      originY,
      hudTopY,
      hudH,
      hudSafeBottomPx
    };
  }

  getDropWorldY(view) {
    const topY = this.getTopTowerY();
    const desired = topY - Math.round(154 * Math.max(0.95, this.sizeScale));
    const minScreenY = view.hudSafeBottomPx + Math.round(62 * this.sizeScale * view.scale);
    const minWorldY = this.cameraY + (minScreenY - view.originY) / view.scale;
    return Math.max(minWorldY, Math.min(PEDESTAL_TOP_Y - 185, desired));
  }

  computeLandingGuideY(x, startWorldY) {
    let bestY = PEDESTAL_TOP_Y;
    const halfPed = this.pedestalWidth * 0.5;
    if (Math.abs(x - WORLD_CENTER_X) > halfPed) {
      bestY = LAVA_Y;
    } else if (this.stageMode === 'seesaw' && this.pedestal) {
      bestY = PEDESTAL_TOP_Y + Math.tan(this.pedestal.angle || 0) * (x - WORLD_CENTER_X);
    }
    for (const h of this.stackedHumans) {
      if (!h.bounds) continue;
      if (x >= h.bounds.min.x - 6 && x <= h.bounds.max.x + 6) {
        if (h.bounds.min.y > startWorldY && h.bounds.min.y < bestY) {
          bestY = h.bounds.min.y;
        }
      }
    }
    return bestY;
  }

  /**
   * 見た目（スプライト画像）と1〜2px以内で完全一致する剛体ボディを生成する。
   * - 厳密な重心オフセット (spriteOffsetX, spriteOffsetY) を保持し、描画時に完全同期！
   * - 反発 0.0 / 摩擦 0.78 / 静摩擦 1.15 で本家どうぶつタワーバトルの重厚＆引っ掛かり挙動を再現！
   */
  createExactHumanBody(spriteCenterX, spriteCenterY, angle, fighter, ownerLabel) {
    const spriteSize = BASE_SPRITE_SIZE * this.sizeScale;
    const drawable = getFighterDrawable(fighter, false);
    const boxes = extractSilhouetteBoxes(drawable);
    const dens = (0.0014 + ((fighter.stats?.weight || 65) / 100) * 0.0014) * this.sizeScale;

    let body = null;
    let spriteOffsetX = 0;
    let spriteOffsetY = 0;

    if (boxes && boxes.length > 0) {
      const partOpts = {
        friction: 0.78,
        frictionStatic: 1.15,
        restitution: 0.0,
        slop: 0.008,
        density: dens
      };
      const parts = boxes.map((bx) =>
        Matter.Bodies.rectangle(
          bx.cx * spriteSize,
          bx.cy * spriteSize,
          Math.max(2.5, bx.w * spriteSize),
          Math.max(2.5, bx.h * spriteSize),
          partOpts
        )
      );
      body = Matter.Body.create({
        parts,
        friction: 0.78,
        frictionStatic: 1.15,
        restitution: 0.0,
        slop: 0.008,
        frictionAir: 0.018
      });
      // Matter.Body.create は全パーツの重心へ body.position を設定するため、
      // スプライト中心(0,0) - 重心(body.position) が厳密な描画オフセットになる！
      spriteOffsetX = -body.position.x;
      spriteOffsetY = -body.position.y;
    } else {
      body = Matter.Bodies.rectangle(0, 0, spriteSize * 0.68, spriteSize * 0.88, {
        friction: 0.78,
        frictionStatic: 1.15,
        restitution: 0.0,
        slop: 0.008,
        frictionAir: 0.018,
        density: dens
      });
    }

    // 待機ゴーストと1pxもズレずにその場から自然落下するよう、回転後の重心位置へ配置！
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const rotOffX = spriteOffsetX * cosA - spriteOffsetY * sinA;
    const rotOffY = spriteOffsetX * sinA + spriteOffsetY * cosA;
    Matter.Body.setPosition(body, {
      x: spriteCenterX - rotOffX,
      y: spriteCenterY - rotOffY
    });
    Matter.Body.setAngle(body, angle);
    Matter.Body.setVelocity(body, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(body, 0);

    body.isTowerHuman = true;
    body.fighter = fighter;
    body.owner = ownerLabel;
    body.sizeScale = this.sizeScale;
    body.spriteSize = spriteSize;
    body.spriteOffsetX = spriteOffsetX;
    body.spriteOffsetY = spriteOffsetY;
    body.landedOnce = false;
    body.landedAt = 0;
    return body;
  }

  spawnTowerHuman(x, angle, ownerLabel, fighterOverride = null) {
    const f = fighterOverride || this.currentDropFighter || (ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter);
    const view = this.computeViewLayout();
    const dropY = this.getDropWorldY(view);

    const b = this.createExactHumanBody(x, dropY, angle, f, ownerLabel);
    this.stackedHumans.push(b);
    Matter.Composite.add(this.engine.world, b);

    this.lastDropper = ownerLabel;
    this.waitingSettle = true;
    this.settleTimer = performance.now();
    this.calmFrames = 0;
    this.hadDangerDuringSettle = false;
    this.wobbleDanger = false;

    playSE('pop', 0.82);
    const whoName = ownerLabel === 'p1' ? this.p1Name : this.p2Name;
    announceAction('bridge_drop', `${whoName}、${this.stackedHumans.length}人目を投下！`, { minGapMs: 650 });
    this.callbacks.onTurn?.(`バランス判定中（現在 ${this.stackedHumans.length}人積み）`);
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
    this.windDir = Math.random() < 0.5 ? 1 : -1;
    const base = this.windMode === 'always' ? 0.55 : 0.45;
    const extra = Math.min(0.45, Math.max(0, this.stackedHumans.length - 5) * 0.06);
    this.targetWindStrength = Math.min(1.0, base + extra * Math.random());
  }

  spawnDustBurst(x, y, color, count = 8) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * Math.random();
      const sp = 0.8 + Math.random() * 2.0;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 18,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.4,
        r: 2.5 + Math.random() * 3.5,
        color,
        born: now,
        dur: 380 + Math.random() * 180
      });
    }
  }

  spawnWaterSplash(x, y) {
    const now = performance.now();
    for (let i = 0; i < 24; i++) {
      const a = -Math.PI * (0.15 + Math.random() * 0.7);
      const sp = 3.5 + Math.random() * 6.5;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 34,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: 4 + Math.random() * 5.5,
        color: i % 3 === 0 ? '#ffffff' : (i % 2 === 0 ? '#ff944d' : '#ff5e78'),
        born: now,
        dur: 680 + Math.random() * 260
      });
    }
  }

  addPopup(text, x, y, color = '#ffe047') {
    this.popups.push({ text, x, y, color, born: performance.now(), dur: 1100 });
  }

  onNetworkAction(data) {
    if (!data) return;
    if (data.kind === 'tower_drop') {
      this.spawnTowerHuman(data.x, data.angle, data.owner || 'p2');
    } else if (data.kind === 'tower_aim') {
      if (!this.canIControlNow()) {
        this.cursorX = data.x;
        this.cursorAngle = data.angle;
      }
    }
  }

  bindInput() {
    this.onPointerDown = (e) => {
      if (!this.canIControlNow()) return;
      if (e.button !== undefined && e.button !== 0) return;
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
      const view = this.computeViewLayout();
      const { minX, maxX } = this.getCursorBounds();
      this.cursorX = Math.max(minX, Math.min(maxX, this.pointerStartCursorX + dxPx / Math.max(0.35, view.scale)));
      if (this.isOnline) {
        this.net.send({ kind: 'tower_aim', x: this.cursorX, angle: this.cursorAngle });
      }
    };

    this.onPointerUp = (e) => {
      if (!this.pointerActive || e.pointerId !== this.pointerId) return;
      const elapsed = performance.now() - this.pointerDownAt;
      const wasTap = !this.pointerMoved && elapsed < 260;
      this.pointerActive = false;
      this.pointerId = null;
      try { this.canvas.releasePointerCapture?.(e.pointerId); } catch (_) {}
      // 誤爆ゼロ設計：キャンバス単タップは「45°回転」のみ！投下は下の「人間を投下！」ボタンかSpaceキー専用！
      if (wasTap && this.canIControlNow()) {
        this.rotateRight();
      }
    };

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
  }

  chooseSmartCpuDrop() {
    const { minX, maxX } = this.getCursorBounds();
    const halfPed = this.pedestalWidth * 0.5;
    let targetX = WORLD_CENTER_X + (Math.random() - 0.5) * Math.min(68, halfPed * 0.52);
    const cleanAngles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, Math.PI / 4, (3 * Math.PI) / 4];
    let targetAngle = cleanAngles[Math.floor(Math.random() * cleanAngles.length)];

    if (this.stageMode === 'seesaw' && this.pedestal) {
      const ang = this.pedestal.angle || 0;
      if (Math.abs(ang) > 0.04) {
        const counterSide = ang > 0 ? -1 : 1;
        targetX = WORLD_CENTER_X + counterSide * (36 + Math.random() * 44);
      } else {
        targetX = WORLD_CENTER_X + (Math.random() - 0.5) * 44;
      }
    } else if (this.stackedHumans.length > 0) {
      const sortedByTop = this.stackedHumans
        .slice()
        .sort((a, b) => (a.bounds?.min.y ?? a.position.y) - (b.bounds?.min.y ?? b.position.y));
      const anchor = sortedByTop[Math.random() < 0.74 ? 0 : Math.min(1, sortedByTop.length - 1)];
      const biasToCenter = (WORLD_CENTER_X - anchor.position.x) * 0.28;
      const jitter = (Math.random() - 0.5) * (this.stageMode === 'narrow' ? 22 : 34);
      targetX = Math.max(minX + 18, Math.min(maxX - 18, anchor.position.x + biasToCenter + jitter));
    }

    return {
      x: Math.max(minX, Math.min(maxX, targetX)),
      angle: targetAngle
    };
  }

  updateTurnPrompt() {
    this.currentDropFighter = this.pickNextDropFighter(this.turnOwner);
    this.cursorX = WORLD_CENTER_X;
    this.cursorAngle = 0;
    this.turnStartAt = performance.now();
    this.lastTickSec = -1;
    this.refreshWindForTurn();

    const whoName = this.turnOwner === 'p1' ? this.p1Name : this.p2Name;
    this.turnCutin = {
      text: `${whoName} の番！`,
      color: this.turnOwner === 'p1' ? '#00b4ff' : '#ff477e',
      born: performance.now(),
      dur: 760
    };
    this.callbacks.onTurn?.(`${whoName}の番！スライド＆45°回転で積もう`);

    if (this.turnOwner === 'p2' && !this.isOnline && !this.isLocal2P && !this.finished) {
      if (this.cpuTimer) clearTimeout(this.cpuTimer);
      const plan = this.chooseSmartCpuDrop();
      const startX = this.cursorX;
      const startAng = this.cursorAngle;
      const animStart = performance.now();
      const animDur = 640;
      const tickAnim = () => {
        if (this.finished || !this.running || this.turnOwner !== 'p2' || this.waitingSettle) return;
        const p = Math.min(1, (performance.now() - animStart) / animDur);
        const ease = 1 - Math.pow(1 - p, 3);
        this.cursorX = startX + (plan.x - startX) * ease;
        this.cursorAngle = startAng + (plan.angle - startAng) * ease;
        if (p < 1) requestAnimationFrame(tickAnim);
      };
      requestAnimationFrame(tickAnim);

      this.cpuTimer = setTimeout(() => {
        if (this.finished || !this.running || this.turnOwner !== 'p2' || this.waitingSettle) return;
        this.cursorX = plan.x;
        this.cursorAngle = plan.angle;
        this.spawnTowerHuman(this.cursorX, this.cursorAngle, 'p2', this.currentDropFighter);
      }, 860);
    }
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.updateTurnPrompt();
  }

  isAllSettled() {
    const now = performance.now();
    const elapsed = now - this.settleTimer;
    if (elapsed < 720) return false;
    if (elapsed > 3400) return true;

    const latest = this.stackedHumans[this.stackedHumans.length - 1];
    if (latest && !latest.landedOnce && latest.position.y < FALL_OUT_Y) {
      this.calmFrames = 0;
      return false;
    }

    const humansCalm = this.stackedHumans.every(
      (h) => Matter.Body.getSpeed(h) < 0.22 && Math.abs(h.angularVelocity) < 0.025
    );
    const seesawCalm = this.stageMode !== 'seesaw' || !this.pedestal || Math.abs(this.pedestal.angularVelocity) < 0.015;
    if (humansCalm && seesawCalm) {
      this.calmFrames++;
      return this.calmFrames >= 12; // 約0.2秒しっかり静止を確認してから次ターンへ！
    }
    this.calmFrames = 0;
    return false;
  }

  start() {
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.readyLocked && !this.finished) {
        this.windStrength += (this.targetWindStrength - this.windStrength) * 0.05;

        // 4倍サブステップ＋落下終端速度制限で着地バウンド＆めり込みを完全解消！
        const subDt = FIXED_DT / SUB_STEPS;
        for (let s = 0; s < SUB_STEPS; s++) {
          if (this.stageMode === 'seesaw' && this.pedestal) {
            const ang = this.pedestal.angle;
            const springTorque = -ang * 0.16 - this.pedestal.angularVelocity * 0.72;
            this.pedestal.torque += springTorque;
            if (ang > 0.49) {
              Matter.Body.setAngle(this.pedestal, 0.49);
              if (this.pedestal.angularVelocity > 0) Matter.Body.setAngularVelocity(this.pedestal, 0);
            } else if (ang < -0.49) {
              Matter.Body.setAngle(this.pedestal, -0.49);
              if (this.pedestal.angularVelocity < 0) Matter.Body.setAngularVelocity(this.pedestal, 0);
            }
          }

          if (this.windStrength > 0.04) {
            const gust = 0.72 + 0.28 * Math.sin(now * 0.0032);
            const fx = this.windDir * this.windStrength * gust * 0.00018;
            for (const h of this.stackedHumans) {
              Matter.Body.applyForce(h, h.position, { x: fx, y: 0 });
            }
          }

          // 落下速度の上限キャップ（高空から落ちても衝突エネルギーが暴発して跳ねない！）
          for (const h of this.stackedHumans) {
            if (h.velocity.y > 9.5) {
              Matter.Body.setVelocity(h, { x: h.velocity.x, y: 9.5 });
            }
            // 着地済みの人間が微小ソルバー振動で勝手にズレるのを抑えるデッドゾーン減衰
            if (h.landedOnce && !this.wobbleDanger) {
              const spd = Matter.Body.getSpeed(h);
              const av = Math.abs(h.angularVelocity);
              if (spd < 0.09 && av < 0.006) {
                Matter.Body.setVelocity(h, { x: h.velocity.x * 0.55, y: h.velocity.y * 0.55 });
                Matter.Body.setAngularVelocity(h, h.angularVelocity * 0.55);
              }
            }
          }

          Matter.Engine.update(this.engine, subDt);
        }

        this.updateTimerAndCamera(now);
        this.checkCollapseOrNextTurn(now);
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
      if (ceilSec <= 3 && ceilSec > 0 && ceilSec !== this.lastTickSec) {
        this.lastTickSec = ceilSec;
        playSE('cursor', 0.8);
      }
      if (remSec <= 0) {
        this.addPopup('時間切れ投下!', this.cursorX, this.getDropWorldY(this.computeViewLayout()) - 28, '#ff477e');
        this.dropCurrentHuman();
      }
    }

    // 本家どうぶつタワーバトル準拠の滑らか自動カメラ上昇
    const view = this.computeViewLayout();
    const topY = this.getTopTowerY();
    const desiredTopScreenY = view.hudSafeBottomPx + Math.round(236 * view.scale);
    const targetCamY = Math.min(0, topY - (desiredTopScreenY - view.originY) / view.scale);
    this.cameraY += (targetCamY - this.cameraY) * 0.085;

    // グラつき危険判定
    if (this.waitingSettle && now - this.settleTimer > 420) {
      const halfPed = this.pedestalWidth * 0.5;
      const risky = this.stackedHumans.some((h) => {
        const fastSpin = Math.abs(h.angularVelocity) > 0.042;
        const edgeHang = Math.abs(h.position.x - WORLD_CENTER_X) > halfPed + 14 && h.position.y < PEDESTAL_TOP_Y + 20;
        return fastSpin || (edgeHang && Matter.Body.getSpeed(h) > 0.55);
      });
      this.wobbleDanger = risky;
      if (risky) this.hadDangerDuringSettle = true;
    } else {
      this.wobbleDanger = false;
    }

    const curM = this.getCurrentTowerHeightMeters();
    if (curM > this.peakHeightM) this.peakHeightM = curM;
    const settledCount = this.waitingSettle ? Math.max(0, this.stackedHumans.length - 1) : this.stackedHumans.length;
    if (this.bestStackCount > 0 && !this.bestRecordBeaten && settledCount > this.bestStackCount) {
      this.bestRecordBeaten = true;
      playSE('confirm_big', 0.9);
      this.addPopup('自己ベスト更新!!', WORLD_CENTER_X, topY - 40, '#ffe047');
    }
  }

  checkCollapseOrNextTurn() {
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

      playSE('chiin', 0.95);
      const p1Won = winner === 'p1';
      const didIWin = this.isLocal2P ? p1Won : ((this.myLabel === 'p1' && p1Won) || (this.myLabel === 'p2' && !p1Won));
      this.cheerTimer = setTimeout(() => {
        if (this.running) playSE(didIWin ? 'cheer_win' : 'clap_lose', 0.9);
      }, 320);

      announceAction(
        didIWin ? 'bridge_clear' : 'self_destruct',
        `${this.culpritName}がタワーを崩落させたァ!! ${winner === 'p1' ? this.p1Name : this.p2Name}の勝利だァ!!`
      );
      this.callbacks.onHighlight?.('climax', `③ ${this.culpritName}が人間タワーを大崩落!!`, 500);
      this.finishTimer = setTimeout(() => {
        if (!this.running) return;
        this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
      }, 1300);
      return;
    }

    if (this.waitingSettle && this.isAllSettled()) {
      this.waitingSettle = false;
      this.wobbleDanger = false;
      if (this.hadDangerDuringSettle) {
        this.hadDangerDuringSettle = false;
        playSE('confirm_big', 0.78);
        this.addPopup('耐えたァ!!', WORLD_CENTER_X, this.getTopTowerY() - 34, '#2ee6b8');
      }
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
      funnyAward: `人間タワー記録：${maxCount}人積み（最高 ${this.peakHeightM.toFixed(1)}m）`,
      stackCount: maxCount,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  drawSkyAndBackdrop(ctx, view, now) {
    const { cssW, cssH, originY, scale, isCompact } = view;
    // 本家どうぶつタワーバトル風の爽快＆高コントラスト青空（実写キャラの輪郭が一番クッキリ見える！）
    const altitudeRatio = Math.min(1, Math.max(0, -this.cameraY / 1200));
    const skyGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    skyGrad.addColorStop(0, altitudeRatio > 0.55 ? '#1c4299' : '#3ec7f7');
    skyGrad.addColorStop(0.6, altitudeRatio > 0.55 ? '#48a4f8' : '#7ae0ff');
    skyGrad.addColorStop(1, '#c9f3ff');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // 太陽（右上空でゆったり回転するポップなサンバースト）
    ctx.save();
    const sunX = cssW - (isCompact ? 56 : 112);
    const sunY = view.hudSafeBottomPx + (isCompact ? 34 : 42);
    const sunR = isCompact ? 26 : 34;
    ctx.translate(sunX, sunY);
    ctx.rotate(now * 0.00025);
    ctx.fillStyle = 'rgba(255, 232, 92, 0.36)';
    for (let i = 0; i < 12; i++) {
      ctx.rotate((Math.PI * 2) / 12);
      ctx.beginPath();
      ctx.moveTo(-6, -sunR - 3);
      ctx.lineTo(0, -sunR - 15);
      ctx.lineTo(6, -sunR - 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#ffe552';
    ctx.beginPath();
    ctx.arc(0, 0, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // ふわふわパララックス雲（高さの上昇が気持ちよくわかる！）
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const cloudWorldY = 340 - i * 220;
      const cy = originY + (cloudWorldY - this.cameraY * 0.65) * scale;
      if (cy < -60 || cy > cssH + 60) continue;
      const drift = ((now * (0.011 + (i % 3) * 0.004) * (i % 2 === 0 ? 1 : -1)) + i * 230) % (cssW + 260);
      const cx = (drift < -130 ? drift + cssW + 260 : drift) - 65;
      const cr = (22 + (i % 3) * 9) * scale;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.arc(cx + cr * 0.88, cy - cr * 0.24, cr * 0.82, 0, Math.PI * 2);
      ctx.arc(cx + cr * 1.66, cy + cr * 0.04, cr * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 高度マイルストーン線（2.0m, 4.0m, 6.0m...）
    ctx.save();
    for (let m = 2; m <= 40; m += 2) {
      const wy = PEDESTAL_TOP_Y - m * PX_PER_METER;
      const sy = originY + (wy - this.cameraY) * scale;
      if (sy < view.hudSafeBottomPx + 8 || sy > cssH - 46) continue;
      ctx.strokeStyle = 'rgba(28, 16, 59, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(14, sy);
      ctx.lineTo(cssW - 14, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '800 12px "Lilita One", sans-serif';
      ctx.fillStyle = 'rgba(28, 16, 59, 0.56)';
      ctx.textAlign = 'left';
      ctx.fillText(`${m}.0m`, 14, sy - 5);
    }
    ctx.restore();

    // 強風エフェクト
    if (this.windStrength > 0.06) {
      if (this.windStreaks.length < 12 && Math.random() < 0.32) {
        this.windStreaks.push({
          x: this.windDir > 0 ? -90 : cssW + 90,
          y: view.hudSafeBottomPx + Math.random() * Math.max(80, cssH - view.hudSafeBottomPx - 80),
          len: 55 + Math.random() * 75,
          spd: (8 + this.windStrength * 11) * this.windDir,
          alpha: 0.34 + this.windStrength * 0.35
        });
      }
      ctx.save();
      this.windStreaks = this.windStreaks.filter((ws) => {
        ws.x += ws.spd;
        return ws.x > -140 && ws.x < cssW + 140;
      });
      this.windStreaks.forEach((ws) => {
        ctx.strokeStyle = `rgba(255, 255, 255, ${ws.alpha.toFixed(2)})`;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ws.x, ws.y);
        ctx.lineTo(ws.x - ws.len * Math.sign(ws.spd), ws.y);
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

    ctx.save();
    ctx.translate(originX, originY - this.cameraY * scale);
    ctx.scale(scale, scale);

    if (this.stageMode === 'seesaw') {
      // シーソーの三角支点
      const pivY = PEDESTAL_TOP_Y + pedH / 2;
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

    // メイン台座本体（上面の水平エッジを物理と1px狂わず一致させる！）
    ctx.save();
    ctx.translate(this.pedestal.position.x, this.pedestal.position.y);
    ctx.rotate(this.pedestal.angle || 0);

    if (this.stageMode === 'narrow') {
      // 極細台座：黄黒スリルビーム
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
    } else if (this.stageMode === 'seesaw') {
      // シーソー台座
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
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // 標準台座：本家どうぶつタワーバトルオマージュの「完全水平フラット芝生トップ＋ギザギザ浮島」！
      const topY = -pedH / 2;
      const botY = pedH / 2;
      const teeth = 7;
      const toothW = pedW / teeth;

      // 下部の濃い緑ギザギザ
      ctx.fillStyle = '#1e9e49';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-pedW / 2, topY);
      ctx.lineTo(pedW / 2, topY);
      ctx.lineTo(pedW / 2, topY + 14);
      for (let i = teeth - 1; i >= 0; i--) {
        const txMid = -pedW / 2 + (i + 0.5) * toothW;
        const txLeft = -pedW / 2 + i * toothW;
        ctx.lineTo(txMid, botY + 8);
        ctx.lineTo(txLeft, topY + 14);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 上面の鮮やかな芝生フラットバー（着地ラインが1px単位でクッキリ見える！）
      ctx.fillStyle = '#4de05e';
      ctx.beginPath();
      ctx.roundRect(-pedW / 2, topY, pedW, 13, 3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();

    // 熱湯アウトラインエリア（台座の下に完全分離して重なりゼロ！）
    const lavaScreenY = originY + (LAVA_Y - this.cameraY) * scale;
    if (lavaScreenY < cssH + 20) {
      ctx.save();
      const waterGrad = ctx.createLinearGradient(0, lavaScreenY, 0, cssH + 20);
      waterGrad.addColorStop(0, 'rgba(255, 118, 62, 0.88)');
      waterGrad.addColorStop(0.5, 'rgba(255, 62, 92, 0.92)');
      waterGrad.addColorStop(1, 'rgba(186, 20, 62, 0.96)');
      ctx.fillStyle = waterGrad;
      ctx.beginPath();
      ctx.moveTo(0, cssH + 20);
      ctx.lineTo(0, lavaScreenY);
      for (let wx = 0; wx <= cssW + 24; wx += 24) {
        const waveY = lavaScreenY + Math.sin(wx * 0.03 + now * 0.0042) * 3.5;
        ctx.lineTo(wx, waveY);
      }
      ctx.lineTo(cssW, cssH + 20);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 245, 220, 0.88)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let wx = 0; wx <= cssW + 24; wx += 24) {
        const waveY = lavaScreenY + Math.sin(wx * 0.03 + now * 0.0042) * 3.5;
        if (wx === 0) ctx.moveTo(wx, waveY);
        else ctx.lineTo(wx, waveY);
      }
      ctx.stroke();

      const textY = Math.min(cssH - 12, lavaScreenY + 26);
      if (textY < cssH - 2) {
        ctx.font = '800 13px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#fff9d6';
        ctx.strokeText('落下アウトライン（落ちたら負け！）', cssW / 2, textY);
        ctx.fillText('落下アウトライン（落ちたら負け！）', cssW / 2, textY);
      }
      ctx.restore();
    }
  }

  drawTopHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudH } = view;
    const settledCount = this.waitingSettle ? Math.max(0, this.stackedHumans.length - 1) : this.stackedHumans.length;
    const heightM = this.getCurrentTowerHeightMeters();

    const maxHudW = isCompact ? (cssW - 16) : Math.min(680, cssW - 220);
    const hudLeft = (cssW - maxHudW) / 2;
    const cardW = isCompact ? Math.floor(maxHudW * 0.28) : 168;
    const centerW = maxHudW - cardW * 2 - 14;
    const centerX = hudLeft + cardW + 7;

    const drawPlayerCard = (x, label, isP1, isActive) => {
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

      ctx.font = `900 ${isCompact ? 13 : 15}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(label, x + cardW / 2, hudTopY + (isCompact ? 22 : 24), cardW - 10);
      ctx.fillText(label, x + cardW / 2, hudTopY + (isCompact ? 22 : 24), cardW - 10);

      ctx.font = `800 ${isCompact ? 10 : 11}px "M PLUS Rounded 1c", sans-serif`;
      ctx.fillStyle = isActive ? '#ffe047' : 'rgba(255,255,255,0.75)';
      ctx.fillText(isActive ? '操作中' : '待機中', x + cardW / 2, hudTopY + (isCompact ? 39 : 41), cardW - 10);
      ctx.restore();
    };

    const p1Active = !this.finished && this.turnOwner === 'p1';
    const p2Active = !this.finished && this.turnOwner === 'p2';
    drawPlayerCard(hudLeft, this.p1Name, true, p1Active);
    drawPlayerCard(hudLeft + maxHudW - cardW, this.p2Name, false, p2Active);

    // 中央スコア＆高度パネル
    ctx.save();
    ctx.fillStyle = 'rgba(22, 13, 46, 0.92)';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(centerX, hudTopY, centerW, hudH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${isCompact ? 15 : 19}px "Dela Gothic One", "M PLUS Rounded 1c", sans-serif`;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = isCompact ? 2.2 : 3;
    ctx.fillStyle = '#ffe047';
    const countTxt = `${settledCount}人積み`;
    ctx.strokeText(countTxt, centerX + centerW * 0.34, hudTopY + (isCompact ? 28 : 30), centerW * 0.56);
    ctx.fillText(countTxt, centerX + centerW * 0.34, hudTopY + (isCompact ? 28 : 30), centerW * 0.56);

    ctx.font = `900 ${isCompact ? 15 : 18}px "Lilita One", sans-serif`;
    ctx.fillStyle = '#6be8ff';
    ctx.fillText(`${heightM.toFixed(1)}m`, centerX + centerW * 0.78, hudTopY + (isCompact ? 28 : 30), centerW * 0.38);

    ctx.font = `800 ${isCompact ? 10 : 11}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = this.waitingSettle ? '#ff9f1c' : '#e2dbff';
    const stageName = this.stageMode === 'narrow' ? '極細台座' : (this.stageMode === 'seesaw' ? 'シーソー台座' : '標準台座');
    const subTxt = this.waitingSettle
      ? (this.wobbleDanger ? 'グラグラ危険…耐えろ!!' : 'バランス判定中...')
      : `${stageName} ｜ ${this.charPoolMode === 'random' ? 'ランダム' : '固定'}`;
    ctx.fillText(subTxt, centerX + centerW / 2, hudTopY + hudH - 7, centerW - 14);
    ctx.restore();

    // サブHUD行（持ち時間タイマー＆風向きゲージ）
    const subY = hudTopY + hudH + 6;
    const pills = [];
    if (this.turnTimeLimitSec > 0 && !this.finished) {
      const rem = this.waitingSettle
        ? this.turnTimeLimitSec
        : Math.max(0, this.turnTimeLimitSec - (now - this.turnStartAt) / 1000);
      pills.push({
        kind: 'timer',
        rem,
        urgent: !this.waitingSettle && rem <= 3.5
      });
    }
    if (this.isWindActiveNow() && !this.finished) {
      pills.push({
        kind: 'wind',
        dir: this.windDir,
        str: this.windStrength
      });
    }
    if (pills.length > 0) {
      const pillW = isCompact ? 116 : 138;
      const gap = 8;
      const totalW = pills.length * pillW + (pills.length - 1) * gap;
      let px = (cssW - totalW) / 2;
      pills.forEach((p) => {
        ctx.save();
        if (p.kind === 'timer') {
          ctx.fillStyle = p.urgent ? 'rgba(224, 17, 95, 0.92)' : 'rgba(28, 16, 59, 0.86)';
          ctx.strokeStyle = p.urgent ? '#ffe047' : '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(px, subY, pillW, 24, 12);
          ctx.fill();
          ctx.stroke();

          ctx.font = '800 12px "M PLUS Rounded 1c", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = p.urgent ? '#ffe047' : '#ffffff';
          ctx.fillText(`残り ${Math.ceil(p.rem)}秒`, px + pillW / 2, subY + 16);
        } else {
          ctx.fillStyle = 'rgba(14, 116, 180, 0.92)';
          ctx.strokeStyle = '#9ce9ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(px, subY, pillW, 24, 12);
          ctx.fill();
          ctx.stroke();

          const arrow = p.dir > 0 ? '→' : '←';
          const lv = p.str >= 0.72 ? '強風' : '風';
          ctx.font = '800 12px "M PLUS Rounded 1c", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`${lv} ${arrow.repeat(p.str >= 0.72 ? 2 : 1)}`, px + pillW / 2, subY + 16);
        }
        ctx.restore();
        px += pillW + gap;
      });
    }
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const { cssW, cssH, dpr, originX, originY, scale } = view;
    const ctx = this.ctx;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (this.shake > 0.25) {
      if (getAppSettings().screenShake !== false) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      }
      this.shake *= 0.84;
    }

    // 1. 爽快な青空・太陽・雲・高度線・風ライン
    this.drawSkyAndBackdrop(ctx, view, now);

    // 2. 台座＆落下アウトエリア
    this.drawPedestalAndHotSpring(ctx, view, now);

    // 3. ワールド空間エンティティ
    ctx.save();
    ctx.translate(originX, originY - this.cameraY * scale);
    ctx.scale(scale, scale);

    // 投下待ち人間＆着地ガイドライン（待機位置と落下開始位置が1pxもズレない！）
    if (!this.finished && !this.waitingSettle && !this.readyLocked) {
      const pf = this.currentDropFighter;
      const dropY = this.getDropWorldY(view);
      const landY = this.computeLandingGuideY(this.cursorX, dropY + 20);
      const teamCol = this.turnOwner === 'p1' ? '#0077ff' : '#e0115f';
      const halfSz = (BASE_SPRITE_SIZE * this.sizeScale) / 2;

      ctx.save();
      ctx.strokeStyle = teamCol;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(this.cursorX, dropY + halfSz * 0.45);
      ctx.lineTo(this.cursorX, landY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = teamCol;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.ellipse(this.cursorX, landY, 20 * this.sizeScale, 6 * this.sizeScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // 45°回転直後の角度フィードバック
      const rotAge = now - this.rotateFlashAt;
      if (rotAge >= 0 && rotAge < 420) {
        const deg = (((Math.round((this.cursorAngle * 180) / Math.PI) % 360) + 360) % 360);
        ctx.globalAlpha = Math.max(0, 1 - rotAge / 420);
        ctx.strokeStyle = '#ffe047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(this.cursorX, dropY, halfSz + 6, 0, Math.PI * 2);
        ctx.stroke();

        ctx.font = '900 15px "Lilita One", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#ffe047';
        ctx.strokeText(`${deg}°`, this.cursorX, dropY - halfSz - 10);
        ctx.fillText(`${deg}°`, this.cursorX, dropY - halfSz - 10);
      }

      // 投下待機中の人間（くっきり不透明寄りで角度・輪郭を読みやすく！）
      ctx.globalAlpha = 0.94;
      ctx.translate(this.cursorX, dropY);
      ctx.rotate(this.cursorAngle);
      const pfSrc = getFighterDrawable(pf, false);
      if (pfSrc) ctx.drawImage(pfSrc, -halfSz, -halfSz, halfSz * 2, halfSz * 2);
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

      // グラつき危険時のベクター汗ドロップ演出
      if (this.wobbleDanger && Math.abs(h.angularVelocity) > 0.038) {
        ctx.save();
        const dropPhase = (now * 0.008) % 1;
        ctx.translate(h.position.x + 34 * (h.sizeScale || 1), h.position.y - 36 + dropPhase * 12);
        ctx.fillStyle = '#5ce1ff';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.quadraticCurveTo(7, 2, 0, 8);
        ctx.quadraticCurveTo(-7, 2, 0, -8);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    });

    // ポップアップ文字（耐えたァ!! / 自己ベスト更新!!）
    this.popups = this.popups.filter((p) => now - p.born < p.dur);
    this.popups.forEach((p) => {
      const t = (now - p.born) / p.dur;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 1;
      ctx.translate(p.x, p.y - t * 34);
      ctx.font = '900 24px "Dela Gothic One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 6;
      ctx.fillStyle = p.color;
      ctx.strokeText(p.text, 0, 0);
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    });

    // パーティクル（着地土煙・熱湯水しぶき）
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    this.particles.forEach((pt) => {
      const t = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.22;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - t * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    ctx.restore();

    // 4. スクリーン固定HUD
    this.drawTopHUD(ctx, view, now);

    // 5. ターン交代カットイン帯
    if (this.turnCutin && !this.finished) {
      const el = now - this.turnCutin.born;
      if (el < this.turnCutin.dur) {
        const p = el / this.turnCutin.dur;
        const alpha = p < 0.18 ? p / 0.18 : (p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1);
        const bandY = Math.round(cssH * 0.44);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(20, 11, 46, 0.48)';
        ctx.fillRect(0, bandY - 32, cssW, 64);
        ctx.font = `900 ${view.isCompact ? 30 : 40}px "Lilita One", "Dela Gothic One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 8;
        ctx.fillStyle = this.turnCutin.color;
        ctx.strokeText(this.turnCutin.text, cssW / 2, bandY + 12, cssW - 36);
        ctx.fillText(this.turnCutin.text, cssW / 2, bandY + 12, cssW - 36);
        ctx.restore();
      } else {
        this.turnCutin = null;
      }
    }

    // 6. 崩落決着バナー
    if (this.finished && this.culpritName) {
      const bandY = Math.round(cssH * 0.46);
      ctx.save();
      ctx.fillStyle = 'rgba(89, 13, 34, 0.88)';
      ctx.fillRect(0, bandY - 40, cssW, 80);
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, bandY - 40); ctx.lineTo(cssW, bandY - 40);
      ctx.moveTo(0, bandY + 40); ctx.lineTo(cssW, bandY + 40);
      ctx.stroke();
      ctx.font = `900 ${view.isCompact ? 22 : 30}px "Dela Gothic One", "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 6;
      ctx.fillStyle = '#ffe047';
      ctx.strokeText(`タワー崩壊!! 戦犯：${this.culpritName}`, cssW / 2, bandY + 10, cssW - 28);
      ctx.fillText(`タワー崩壊!! 戦犯：${this.culpritName}`, cssW / 2, bandY + 10, cssW - 28);
      ctx.restore();
    }

    ctx.restore();
  }

  destroy() {
    this.running = false;
    if (this.cpuTimer) clearTimeout(this.cpuTimer);
    if (this.finishTimer) clearTimeout(this.finishTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
  }
}
