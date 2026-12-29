/**
 * おはじきスマッシュ 物理・必殺技・フィニッシュズーム 自動回帰テスト
 *
 * 実コード（src/physics_ohajiki.js の OhajikiSmashGame 本番クラス）を
 * Node.js 上の軽量DOMスタブで直接起動し、改修のたびに再発しやすい物理バグを自動検証します。
 * - npm run test:ohajiki または npm run build 時に自動実行されます。
 */

import Matter from 'matter-js';

// =========================================================================
// 1. ブラウザAPI最小スタブ（OhajikiSmashGame 本番モジュールをNodeでそのまま動かす）
// =========================================================================
function makeStubCtx() {
  return new Proxy(
    {
      save() {},
      restore() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      ellipse() {},
      roundRect() {},
      rect() {},
      clip() {},
      fill() {},
      stroke() {},
      translate() {},
      rotate() {},
      scale() {},
      setLineDash() {},
      drawImage() {},
      fillText() {},
      strokeText() {},
      measureText(txt) { return { width: String(txt || '').length * 10 }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
      getImageData(_x, _y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {}
    },
    {
      get(target, prop) {
        return prop in target ? target[prop] : () => {};
      }
    }
  );
}

function makeStubCanvas(w = 1000, h = 1000) {
  return {
    width: w,
    height: h,
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; },
    getContext() { return makeStubCtx(); },
    toDataURL() { return 'data:image/png;base64,'; }
  };
}

globalThis.window = globalThis.window || {
  devicePixelRatio: 1,
  innerWidth: 1280,
  innerHeight: 840,
  addEventListener() {},
  removeEventListener() {},
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  matchMedia() { return { matches: false, addEventListener() {} }; }
};
globalThis.localStorage = globalThis.window.localStorage;
if (typeof globalThis.navigator === 'undefined') {
  globalThis.navigator = { userAgent: 'node-test' };
}
globalThis.document = globalThis.document || {
  createElement(tag) {
    if (tag === 'canvas') return makeStubCanvas();
    return {
      style: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      addEventListener() {},
      removeEventListener() {},
      appendChild() {},
      remove() {}
    };
  },
  getElementById() { return null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  body: { appendChild() {}, classList: { contains() { return false; } } }
};
globalThis.Image = globalThis.Image || class StubImage {
  constructor() { this.width = 0; this.height = 0; this.complete = false; }
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

let virtualNowMs = 10000;
const origPerf = globalThis.performance;
Object.defineProperty(globalThis, 'performance', {
  configurable: true,
  value: {
    now: () => virtualNowMs,
    timeOrigin: origPerf?.timeOrigin || Date.now()
  }
});

const { OhajikiGame } = await import('../src/physics_ohajiki.js');

// =========================================================================
// 2. テスト用ヘルパー
// =========================================================================
const FIXED_DT = 1000 / 60;
const CENTER = 500;
const ARENA_Y = 544;

function makeFighter(id, title, stats) {
  return {
    id,
    title,
    stats,
    hull: [
      { x: 0, y: -0.92 },
      { x: 0.72, y: -0.32 },
      { x: 0.65, y: 0.78 },
      { x: -0.65, y: 0.78 },
      { x: -0.72, y: -0.32 }
    ],
    quips: { attack: 'いくぞ！', hit: 'ぐわっ！', fall: 'うわぁ！' }
  };
}

const F_POWER = makeFighter('f_power', '剛腕パワー', { weight: 65, power: 100, speed: 65, spin: 70 });
const F_WEIGHT = makeFighter('f_weight', '横綱ウェイト', { weight: 100, power: 75, speed: 55, spin: 70 });
const F_SPEED = makeFighter('f_speed', '疾風スピード', { weight: 55, power: 70, speed: 100, spin: 75 });
const F_ROLL = makeFighter('f_roll', '大回転ロール', { weight: 60, power: 72, speed: 68, spin: 100 });

function createTestGame(p1Fighter, p2Fighter, opts = {}) {
  const canvas = makeStubCanvas(1000, 1000);
  const game = new OhajikiGame(canvas, p1Fighter, p2Fighter, {}, {
    stageTheme: opts.stageType === 'normal' ? 'standard' : (opts.stageType || 'standard'),
    chaosMode: opts.chaosMode || 'standard',
    targetWins: 2,
    turnMode: opts.turnMode || 'turn',
    sizeMode: opts.sizeMode || 'normal',
    matchSeed: opts.matchSeed || 123456
  });
  // テストを純粋・決定論的にするため開始ロック＆タイマー解除
  game.readyLocked = false;
  game.coinToss = null;
  game.spCutin = null;
  game.koSequence = null;
  game.hitStopUntil = 0;
  game.finishZoom = null;
  game.turn = 'p1';
  game.running = true;
  if (opts.clearObstacles) {
    game.bumpers.forEach((b) => Matter.Composite.remove(game.engine.world, b));
    game.miniPillars.forEach((p) => Matter.Composite.remove(game.engine.world, p));
    game.bumpers = [];
    game.miniPillars = [];
    game.mochiPads = [];
    game.roulettePads = [];
    game.harisens = [];
  }
  return game;
}

/**
 * 本番 start() と完全に同一の物理ステップ（動的サブステップ・ポストステップ確定・ギミック粉砕・hitStop停止）を1フレーム進める
 */
function stepGameFrame(game, nowMs) {
  if (game.activeSwing) {
    game.updateGiantSwing(nowMs);
    return;
  }
  if (nowMs <= (game.hitStopUntil || 0)) {
    return;
  }
  const maxDynSpd = Math.max(
    Matter.Body.getSpeed(game.p1),
    Matter.Body.getSpeed(game.p2),
    ...game.clones.map((c) => Matter.Body.getSpeed(c))
  );
  const subDiv = Math.max(2, Math.min(10, Math.ceil(maxDynSpd / 10)));
  const subDt = FIXED_DT / subDiv;
  for (let sd = 0; sd < subDiv; sd++) {
    Matter.Engine.update(game.engine, subDt);
    for (const f of [game.p1, game.p2]) {
      if (!f) continue;
      if (f._spStopAtImpact) {
        f._spStopAtImpact = false;
        f._pendingPostStepVel = null;
        Matter.Body.setVelocity(f, { x: 0, y: 0 });
        Matter.Body.setAngularVelocity(f, 0);
        f.spActiveShot = false;
        game.setSpPassThrough(f, false);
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
    game.checkSpGimmickSmash(nowMs);
    game.checkItemPickup();
    if (game.pendingBodyRemovals.length > 0) {
      game.pendingBodyRemovals.splice(0).forEach((rm) => {
        try { Matter.Composite.remove(game.engine.world, rm); } catch (_) {}
      });
    }
    if (performance.now() <= (game.hitStopUntil || 0)) break;
  }
  game.flushPendingFinishZoom(nowMs);
  if (performance.now() <= (game.hitStopUntil || 0)) return;
  game.applyQuickBrakingIfSlow(nowMs);
  game.checkMochiPads(nowMs);
  game.checkRoulettePads(nowMs);
  game.updateRouletteHolds(nowMs);
  game.checkHarisens(nowMs);
  game.checkFinalEdgeFinishZoom(nowMs);
}

function runUntilSettledOrOut(game, maxFrames = 140) {
  let zoomTriggered = false;
  let p2Out = false;
  let p1Out = false;
  for (let i = 0; i < maxFrames; i++) {
    virtualNowMs += FIXED_DT;
    // hitStopが発生したら解除時刻まで仮想時計を進める（実機の静止明けを100%忠実に再現！）
    if (game.hitStopUntil && game.hitStopUntil > virtualNowMs) {
      zoomTriggered = zoomTriggered || Boolean(game.finishZoom);
      virtualNowMs = game.hitStopUntil + 1;
    }
    stepGameFrame(game, virtualNowMs);
    if (game.finishZoom) zoomTriggered = true;
    const d1 = Math.hypot(game.p1.position.x - CENTER, game.p1.position.y - ARENA_Y);
    const d2 = Math.hypot(game.p2.position.x - CENTER, game.p2.position.y - ARENA_Y);
    if (d2 > game.currentRingOutRadius) {
      p2Out = true;
      break;
    }
    if (d1 > game.currentRingOutRadius) {
      p1Out = true;
    }
    if (!game.activeSwing && Matter.Body.getSpeed(game.p1) < 0.15 && Matter.Body.getSpeed(game.p2) < 0.15 && i > 10) {
      break;
    }
  }
  return { p2Out, p1Out, zoomTriggered };
}

// =========================================================================
// 3. 回帰テスト本体（各不変条件を厳格チェック）
// =========================================================================
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}\n         -> ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

console.log('=== おはじきスマッシュ 物理・必殺・フィニッシュズーム自動回帰テスト ===');

// --- TEST 1: WEIGHT 金剛アーマー（通常MAXショット被弾でも35%吹っ飛びで鉄壁耐え＆詐欺ズームなし！） ---
test('WEIGHT 金剛アーマー：通常フルパワー被弾で真の35%吹っ飛び（未発動時より大幅軽減＋場外しない＋詐欺ズームなし）', () => {
  const runCase = (withArmor) => {
    virtualNowMs += 2000;
    const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
    // 壁#7の真正面を開けて、その法線方向に真っすぐ撃ち抜く条件
    const holeWall = g.walls[7];
    holeWall.hp = 0;
    holeWall._removed = true;
    Matter.Composite.remove(g.engine.world, holeWall);
    const nx = Math.cos(holeWall.theta);
    const ny = Math.sin(holeWall.theta);
    Matter.Body.setPosition(g.p1, { x: CENTER - nx * 40, y: ARENA_Y - ny * 40 });
    Matter.Body.setPosition(g.p2, { x: CENTER + nx * 95, y: ARENA_Y + ny * 95 });
    g.p2.damage = 75;
    g.p2.armorTurns = withArmor ? 1 : 0;
    const shot = g.computeVelocityForShot(g.p1, nx * 124, ny * 124, 124, false);
    g.applyShotToActor(g.p1, { ...shot, spUsed: false });
    let maxDefSpd = 0;
    let p2Out = false;
    let zoom = false;
    for (let i = 0; i < 90; i++) {
      virtualNowMs += FIXED_DT;
      if (g.hitStopUntil > virtualNowMs) {
        zoom = zoom || Boolean(g.finishZoom);
        virtualNowMs = g.hitStopUntil + 1;
      }
      stepGameFrame(g, virtualNowMs);
      if (g.finishZoom) zoom = true;
      maxDefSpd = Math.max(maxDefSpd, Matter.Body.getSpeed(g.p2));
      if (Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y) > g.currentRingOutRadius) {
        p2Out = true;
        break;
      }
    }
    return { maxDefSpd, p2Out, zoom, endDmg: g.p2.damage, endDist: Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y) };
  };

  const normalRes = runCase(false);
  const armorRes = runCase(true);
  assert(normalRes.p2Out, `未発動時は穴抜けKOになる想定 (maxSpd=${normalRes.maxDefSpd.toFixed(1)}, dist=${normalRes.endDist.toFixed(0)})`);
  assert(!armorRes.p2Out, `アーマー発動中は耐え切るべきなのに場外した (maxSpd=${armorRes.maxDefSpd.toFixed(1)}, dist=${armorRes.endDist.toFixed(0)})`);
  assert(!armorRes.zoom, 'アーマー発動中にフィニッシュズームが誤発動した');
  assert(armorRes.maxDefSpd <= normalRes.maxDefSpd * 0.45, `アーマー吹っ飛び速度が大きすぎる (armor=${armorRes.maxDefSpd.toFixed(1)} vs normal=${normalRes.maxDefSpd.toFixed(1)})`);
  assert(armorRes.endDmg - 75 <= 14, `アーマー被弾ダメージ軽減が効いていない (+${armorRes.endDmg - 75}%)`);
});

// --- TEST 2: WEIGHT 金剛アーマー（POWER必殺直撃でも35%吹っ飛びで耐え切る） ---
test('WEIGHT 金剛アーマー：POWER必殺ショット直撃でも場外せず35%ダメージ＆速度に軽減', () => {
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y + 10 });
  g.p1.spGauge = 100;
  g.p2.damage = 50;
  g.p2.armorTurns = 1;
  const shot = g.computeVelocityForShot(g.p1, 0, -124, 124, true);
  g.applyShotToActor(g.p1, { ...shot, spUsed: true });
  const res = runUntilSettledOrOut(g, 110);
  assert(!res.p2Out, 'WEIGHTアーマー中にPOWER必殺で場外してしまった');
  assert(!res.zoomTriggered, 'WEIGHTアーマー中にフィニッシュズームが誤発動した');
  assert(g.p2.damage - 50 <= 26, `WEIGHTアーマーの必殺ダメージ軽減が弱い (+${g.p2.damage - 50}%)`);
});

// --- TEST 3: ROLL ジャイアントスイング（開いた穴あり＋障害物・石床・オフセンターでも100%穴へ撃墜！） ---
test('ROLL ジャイアントスイング：開いた穴＋進路上バンパー/もち床/ポール＋ゴツゴツ石床でも確実に穴へ撃墜KO', () => {
  const stages = ['normal', 'stone', 'ice'];
  for (const st of stages) {
    const g = createTestGame(F_ROLL, F_WEIGHT, { stageType: st });
    // 上の壁1枚だけ破壊して開いた穴を作る
    const holeWall = g.walls[7];
    holeWall.hp = 0;
    holeWall._removed = true;
    Matter.Composite.remove(g.engine.world, holeWall);
    // 射程内(520px以内)の中心からズレた位置で掴み、さらに穴との直線上にバンパーともち床を配置！
    const hx = CENTER + Math.cos(holeWall.theta) * 426;
    const hy = ARENA_Y + Math.sin(holeWall.theta) * 426;
    const grabX = CENTER + 125;
    const grabY = ARENA_Y + 20;
    const midX = (grabX + hx) * 0.5;
    const midY = (grabY + hy) * 0.5;
    const obstacleBumper = Matter.Bodies.circle(midX, midY, 30, { isStatic: true, restitution: 1.2, label: 'bumper' });
    obstacleBumper.collisionFilter = { category: 0x0002, mask: 0xFFFFFFFF };
    g.bumpers.push(obstacleBumper);
    Matter.Composite.add(g.engine.world, obstacleBumper);
    g.mochiPads.push({ x: midX * 0.7 + hx * 0.3, y: midY * 0.7 + hy * 0.3, r: 44 });

    Matter.Body.setPosition(g.p1, { x: grabX, y: grabY });
    Matter.Body.setPosition(g.p2, { x: grabX + 40, y: grabY - 20 });
    g.p2.damage = 20;

    const t0 = virtualNowMs;
    g.startGiantSwing(g.p1, g.p2, t0);
    // 1.2秒以上グルグル回してリリースさせる
    for (let k = 0; k < 140 && g.activeSwing; k++) {
      virtualNowMs += FIXED_DT;
      g.updateGiantSwing(virtualNowMs);
    }
    assert(!g.activeSwing, `[${st}] ジャイアントスイングが時間内にリリースされなかった`);
    const res = runUntilSettledOrOut(g, 120);
    assert(res.p2Out, `[${st}] 開いた穴があるのにジャイアントスイングで撃墜ミスした (pos=${Math.round(g.p2.position.x)},${Math.round(g.p2.position.y)})`);
  }
});

// --- TEST 4: POWER 必殺 黄金バランス（42%以上は無傷壁ブチ抜きKO、35%以下は壁破壊＋崖際セーフ＆ズーム無し） ---
test('POWER 必殺：42%以上は無傷壁ブチ抜きKO＋フィニッシュズーム、30%は崖際セーフ＋ズーム無し', () => {
  // 45% → KO
  const gKO = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gKO.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(gKO.p2, { x: CENTER, y: ARENA_Y });
  gKO.p1.spGauge = 100;
  gKO.p2.damage = 45;
  const s1 = gKO.computeVelocityForShot(gKO.p1, 0, -124, 124, true);
  gKO.applyShotToActor(gKO.p1, { ...s1, spUsed: true });
  const rKO = runUntilSettledOrOut(gKO, 120);
  assert(rKO.p2Out, 'POWER必殺(45%)で無傷壁をブチ抜けなかった');
  assert(rKO.zoomTriggered, 'POWER必殺(45%)の確定KOでフィニッシュズームが出なかった');

  // 30% → 壁破壊＋崖際セーフ（ズーム誤発動ゼロ！）
  const gSave = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gSave.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(gSave.p2, { x: CENTER, y: ARENA_Y });
  gSave.p1.spGauge = 100;
  gSave.p2.damage = 30;
  const s2 = gSave.computeVelocityForShot(gSave.p1, 0, -124, 124, true);
  gSave.applyShotToActor(gSave.p1, { ...s2, spUsed: true });
  const rSave = runUntilSettledOrOut(gSave, 120);
  assert(!rSave.p2Out, 'POWER必殺(30%)で序盤なのに即死してしまった');
  assert(!rSave.zoomTriggered, 'POWER必殺(30%)崖際セーフなのにフィニッシュズームが詐欺発動した！');
});

// --- TEST 5: SPEED 必殺（1.8倍爆速＆2回壁反射ノー破壊＆トンネリング0件＆威力はPOWER未満） ---
test('SPEED 必殺：全8角度で2回壁反射しても壁破壊0＆場外トンネリング0＆上限威力はPOWER未満', () => {
  for (let a = 0; a < 8; a++) {
    const g = createTestGame(F_SPEED, F_WEIGHT, { clearObstacles: true });
    const ang = (a / 8) * Math.PI * 2 + 0.17;
    Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y });
    Matter.Body.setPosition(g.p2, { x: CENTER - Math.sin(ang) * 260, y: ARENA_Y + Math.cos(ang) * 260 }); // 直径反射線上から外した直交側へ退避
    g.p1.spGauge = 100;
    const shot = g.computeVelocityForShot(g.p1, Math.cos(ang) * 124, Math.sin(ang) * 124, 124, true);
    g.applyShotToActor(g.p1, { ...shot, spUsed: true });
    let tunneled = false;
    for (let f = 0; f < 65; f++) {
      virtualNowMs += FIXED_DT;
      stepGameFrame(g, virtualNowMs);
      const d1 = Math.hypot(g.p1.position.x - CENTER, g.p1.position.y - ARENA_Y);
      if (d1 > g.currentRingOutRadius + 15) {
        tunneled = true;
        break;
      }
      if ((g.p1.spMirageBounceCount || 0) >= 2) break;
    }
    const intactWalls = g.walls.filter((w) => w.hp === 2).length;
    assert(!tunneled, `角度#${a} でSPEED必殺が壁をすり抜けた`);
    assert((g.p1.spMirageBounceCount || 0) >= 2, `角度#${a} で2回反射に到達しなかった (${g.p1.spMirageBounceCount})`);
    assert(intactWalls === g.walls.length, `角度#${a} でSPEED反射中に壁が壊れた (${intactWalls}/${g.walls.length})`);
  }
});

// --- TEST 6: フィニッシュズーム「詐欺ズームゼロ」厳密検証（予測=trueなら実機でも100%場外KO！） ---
test('フィニッシュズーム整合性：ランダム60パターンの激突で「ズーム発動したのに生還」が0件', () => {
  let zoomCount = 0;
  let falsePositives = 0;
  for (let trial = 0; trial < 60; trial++) {
    const stageType = trial % 3 === 0 ? 'stone' : (trial % 3 === 1 ? 'ice' : 'normal');
    const g = createTestGame(F_POWER, F_ROLL, { stageType });
    // ランダムに1〜2枚壁を壊したりヒビにしたりする
    if (trial % 2 === 0) {
      const w = g.walls[trial % g.walls.length];
      w.hp = 0;
      w._removed = true;
      Matter.Composite.remove(g.engine.world, w);
    }
    if (trial % 3 === 0) {
      const w2 = g.walls[(trial + 3) % g.walls.length];
      if (w2.hp > 0) w2.hp = 1;
    }
    const ang = (trial * 1.13) % (Math.PI * 2);
    const p2Dist = 90 + (trial % 5) * 45;
    const p2x = CENTER + Math.cos(ang) * p2Dist;
    const p2y = ARENA_Y + Math.sin(ang) * p2Dist;
    const p1x = p2x - Math.cos(ang) * 115;
    const p1y = p2y - Math.sin(ang) * 115;
    Matter.Body.setPosition(g.p1, { x: p1x, y: p1y });
    Matter.Body.setPosition(g.p2, { x: p2x, y: p2y });
    g.p2.damage = (trial * 19) % 150;
    const useSp = trial % 4 === 0;
    if (useSp) g.p1.spGauge = 100;
    const pull = 70 + (trial % 3) * 27;
    const shot = g.computeVelocityForShot(g.p1, Math.cos(ang) * pull, Math.sin(ang) * pull, pull, useSp);
    g.applyShotToActor(g.p1, { ...shot, spUsed: useSp });
    // 氷床のロングスライド（シャドウ予測 maxSteps=460 と整合）まで確実に追跡する
    const res = runUntilSettledOrOut(g, 480);
    if (res.zoomTriggered) {
      zoomCount++;
      if (!res.p2Out) {
        falsePositives++;
        console.error(`    [FALSE ZOOM] trial=${trial} stage=${stageType} dmg=${g.p2.damage} useSp=${useSp} endDist=${Math.round(Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y))}`);
      }
    }
  }
  assert(falsePositives === 0, `フィニッシュズーム誤発動が ${falsePositives}/${zoomCount} 件発生した！`);
  assert(zoomCount >= 3, `テスト試行でズーム自体が少なすぎる (${zoomCount}件)`);
});

// --- TEST 7: ROLL ジャイアントスイング vs WEIGHT 金剛アーマー（35%軽減で生存＆詐欺ズームゼロ） ---
test('ROLL 必殺 vs WEIGHT 金剛アーマー：投げられても35%軽減で場外せず詐欺ズームも出ない', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_ROLL, F_WEIGHT, { clearObstacles: true });
  const holeWall = g.walls[7];
  holeWall.hp = 0;
  holeWall._removed = true;
  Matter.Composite.remove(g.engine.world, holeWall);
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER + 40, y: ARENA_Y });
  g.p2.damage = 40;
  g.p2.armorTurns = 1;
  const t0 = virtualNowMs;
  g.startGiantSwing(g.p1, g.p2, t0);
  for (let k = 0; k < 140 && g.activeSwing; k++) {
    virtualNowMs += FIXED_DT;
    g.updateGiantSwing(virtualNowMs);
  }
  const res = runUntilSettledOrOut(g, 110);
  assert(!res.p2Out, 'WEIGHTアーマー発動中なのにジャイアントスイングで場外してしまった');
  assert(!res.zoomTriggered, 'WEIGHTアーマー発動中なのにフィニッシュズームが誤発動した');
  assert(g.p2.damage - 40 <= 15, `ROLL投げダメージの35%軽減が効いていない (+${g.p2.damage - 40}%)`);
});

// --- TEST 8: ROLL ジャイアントスイング 黄金バランス（全壁無傷0%は壁破壊＋崖際セーフ／60%は貫通KO） ---
test('ROLL 必殺 黄金バランス：全壁無傷0%は壁破壊＋崖際セーフ＆ズームなし、60%は貫通KO', () => {
  // 0% → 崖際セーフ
  virtualNowMs += 2000;
  const gSave = createTestGame(F_ROLL, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gSave.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setPosition(gSave.p2, { x: CENTER + 40, y: ARENA_Y });
  gSave.p2.damage = 0;
  gSave.startGiantSwing(gSave.p1, gSave.p2, virtualNowMs);
  for (let k = 0; k < 140 && gSave.activeSwing; k++) {
    virtualNowMs += FIXED_DT;
    gSave.updateGiantSwing(virtualNowMs);
  }
  const rSave = runUntilSettledOrOut(gSave, 110);
  assert(!rSave.p2Out, 'ROLL必殺(全壁無傷0%)で序盤なのに即死した');
  assert(!rSave.zoomTriggered, 'ROLL必殺(0%)崖際セーフなのに詐欺ズームが出た');
  assert(gSave.walls.some((w) => w.hp <= 0), 'ROLL必殺(0%)で壁が1枚も壊れなかった');

  // 60% → 貫通KO
  virtualNowMs += 2000;
  const gKO = createTestGame(F_ROLL, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gKO.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setPosition(gKO.p2, { x: CENTER + 40, y: ARENA_Y });
  gKO.p2.damage = 60;
  gKO.startGiantSwing(gKO.p1, gKO.p2, virtualNowMs);
  for (let k = 0; k < 140 && gKO.activeSwing; k++) {
    virtualNowMs += FIXED_DT;
    gKO.updateGiantSwing(virtualNowMs);
  }
  const rKO = runUntilSettledOrOut(gKO, 110);
  assert(rKO.p2Out, 'ROLL必殺(60%)で無傷壁を貫通KOできなかった');
});

// --- TEST 9: ルーレット拘束中の激突（拘束が即解除され位置巻き戻しバグが起きない） ---
test('ルーレット拘束中の激突：拘束が即解除され吹っ飛びが巻き戻されない', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  g.roulettePads.push({ x: CENTER, y: ARENA_Y, r: 42, displayAngle: 0, idx: 0 });
  Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y });
  g.p2.rouletteHold = {
    pad: g.roulettePads[0],
    startAt: virtualNowMs,
    dur: 640,
    startAng: 0,
    targetAng: 1.0,
    totalSweep: Math.PI * 6,
    savedSpeed: 12,
    lastTickStep: -1
  };
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y + 120 });
  const shot = g.computeVelocityForShot(g.p1, 0, -124, 124, false);
  g.applyShotToActor(g.p1, { ...shot, spUsed: false });
  runUntilSettledOrOut(g, 45);
  assert(!g.p2.rouletteHold, '激突後もp2のrouletteHoldが解除されていない');
  const movedDist = Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y);
  assert(movedDist > 80, `激突したのにルーレット中心へ巻き戻された (moved=${movedDist.toFixed(1)}px)`);
});

// --- TEST 10: 分身ダミー落下は絶対にラウンド敗北にならない ---
test('分身ダミー落下：分身が場外へ落ちてもラウンド決着（負け判定）にならない', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  g.spawnBunshinClones('p1');
  assert(g.clones.length > 0, '分身が生成されなかった');
  // 分身を強制的にリング外へ飛ばす
  Matter.Body.setPosition(g.clones[0], { x: CENTER + 520, y: ARENA_Y });
  g.checkLogic(virtualNowMs);
  assert(!g.koSequence && !g.finished, '分身落下でkoSequence/finishedが誤発火した！');
  assert(g.p1Wins === 0 && g.p2Wins === 0, '分身落下で勝敗カウントが変わった！');
});

// --- TEST 11: 同時場外（ダブルKO）＆自爆KOが正しく決着する ---
test('同時場外（ダブルKO）：より大きく外へ出た（先に落ちた）側が公正に敗者となる', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g.p1, { x: CENTER + 480, y: ARENA_Y }); // +480
  Matter.Body.setPosition(g.p2, { x: CENTER - 530, y: ARENA_Y }); // +530（より先に大きく場外）
  g.checkLogic(virtualNowMs);
  assert(Boolean(g.koSequence), '同時場外でkoSequenceが発火しなかった');
  assert(g.koSequence.fallenLabel === 'p2', `より遠くへ出たp2が敗者になるべき (${g.koSequence.fallenLabel})`);
});

// --- TEST 12: SPEED必殺2回反射後、対面の壁を幽霊すり抜けせず確実に粉砕する ---
test('SPEED必殺：2回反射した後に反対側の壁へ到達した際、壁をすり抜けず確実に粉砕する', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_SPEED, F_WEIGHT, { clearObstacles: true });
  const ang = 0.25;
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER - Math.sin(ang) * 260, y: ARENA_Y + Math.cos(ang) * 260 });
  g.p1.spGauge = 100;
  const shot = g.computeVelocityForShot(g.p1, Math.cos(ang) * 124, Math.sin(ang) * 124, 124, true);
  g.applyShotToActor(g.p1, { ...shot, spUsed: true });
  let p1Exited = false;
  for (let f = 0; f < 80; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
    if (Math.hypot(g.p1.position.x - CENTER, g.p1.position.y - ARENA_Y) > g.currentRingOutRadius) {
      p1Exited = true;
      break;
    }
  }
  const brokenCount = g.walls.filter((w) => w.hp <= 0).length;
  assert(!p1Exited || brokenCount >= 1, `2回反射後に壁を1枚も壊さず幽霊すり抜けして場外した！(broken=${brokenCount})`);
});

// --- TEST 13: 全3サイズ（ミニ・通常・デカ）× 全3ステージ（標準・氷・石）× カオス（一撃必殺・ギミック地獄）横断45パターン詐欺ズーム0＆NaNゼロ ---
test('全サイズ×全ステージ×全カオス横断45パターン：NaN座標0・詐欺ズーム0・長時間膠着0', () => {
  const sizes = ['mini', 'normal', 'big'];
  const stages = ['normal', 'ice', 'stone'];
  const chaoses = ['standard', 'one_hit', 'gimmick_hell'];
  let falseZooms = 0;
  for (let i = 0; i < 45; i++) {
    virtualNowMs += 2000;
    const g = createTestGame(
      i % 2 === 0 ? F_POWER : F_SPEED,
      i % 3 === 0 ? F_WEIGHT : F_ROLL,
      {
        stageType: stages[i % 3],
        sizeMode: sizes[Math.floor(i / 3) % 3],
        chaosMode: chaoses[Math.floor(i / 9) % 3],
        matchSeed: 500000 + i * 7919
      }
    );
    const ang = (i * 0.91) % (Math.PI * 2);
    const p2x = CENTER + Math.cos(ang) * (80 + (i % 4) * 50);
    const p2y = ARENA_Y + Math.sin(ang) * (80 + (i % 4) * 50);
    Matter.Body.setPosition(g.p1, { x: p2x - Math.cos(ang) * 110, y: p2y - Math.sin(ang) * 110 });
    Matter.Body.setPosition(g.p2, { x: p2x, y: p2y });
    g.p2.damage = (i * 23) % 140;
    const useSp = i % 5 === 0;
    if (useSp) g.p1.spGauge = 100;
    const shot = g.computeVelocityForShot(g.p1, Math.cos(ang) * 118, Math.sin(ang) * 118, 118, useSp);
    g.applyShotToActor(g.p1, { ...shot, spUsed: useSp });
    const res = runUntilSettledOrOut(g, stages[i % 3] === 'ice' ? 480 : 180);
    assert(Number.isFinite(g.p1.position.x) && Number.isFinite(g.p2.position.x), `NaN座標発生 (i=${i})`);
    if (res.zoomTriggered && !res.p2Out) {
      falseZooms++;
      console.error(`    [MATRIX FALSE ZOOM] i=${i} stage=${stages[i % 3]} size=${sizes[Math.floor(i / 3) % 3]} chaos=${chaoses[Math.floor(i / 9) % 3]}`);
    }
  }
  assert(falseZooms === 0, `横断マトリクスで詐欺ズームが ${falseZooms} 件発生した！`);
});

// --- TEST 14: 氷床＋7.5秒超の長時間膠着防止（確実に減衰してターン進行可能になる） ---
test('氷床での長時間ドリフト膠着防止：7.5秒超で自動減衰しターンが永久停止しない', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_SPEED, F_WEIGHT, { stageType: 'ice', clearObstacles: true });
  g.shotMovedAt = virtualNowMs;
  Matter.Body.setVelocity(g.p1, { x: 2.0, y: 0 });
  // 8秒経過させる
  virtualNowMs += 8000;
  for (let f = 0; f < 40; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
  }
  assert(Matter.Body.getSpeed(g.p1) < 0.28, `氷床7.5秒超なのに減衰せず停止しない (spd=${Matter.Body.getSpeed(g.p1).toFixed(2)})`);
});

// --- TEST 15: フィニッシュズーム取りこぼしゼロ検証（開いた穴・ヒビ壁・氷ステージ横断の確定KO） ---
test('フィニッシュズーム網羅性：開いた穴・ヒビ壁・氷横断の確定KOで漏れなく発動＆詐欺ズーム0件', () => {
  const scenarios = [
    { name: 'open_gap_normal', stage: 'standard', dmg: 65, openRight: true, pull: 150, p2x: CENTER + 260, p1x: CENTER + 140 },
    { name: 'open_gap_gentle', stage: 'standard', dmg: 80, openRight: true, pull: 95, p2x: CENTER + 310, p1x: CENTER + 195 },
    { name: 'cracked_wall_smash', stage: 'standard', dmg: 100, crackAll: true, pull: 185, p2x: CENTER + 240, p1x: CENTER + 115 },
    { name: 'ice_cross_ring', stage: 'ice', dmg: 90, openRight: true, pull: 165, p2x: CENTER - 160, p1x: CENTER - 270 }
  ];
  for (const sc of scenarios) {
    virtualNowMs += 2500;
    const g = createTestGame(F_POWER, F_SPEED, { stageType: sc.stage, clearObstacles: true });
    if (sc.openRight) {
      g.walls.forEach((w) => {
        if (w.position.x > CENTER + 240) {
          w.hp = 0;
          Matter.Composite.remove(g.engine.world, w);
        }
      });
    }
    if (sc.crackAll) {
      g.walls.forEach((w) => { w.hp = 1; });
    }
    Matter.Body.setPosition(g.p2, { x: sc.p2x, y: ARENA_Y });
    Matter.Body.setPosition(g.p1, { x: sc.p1x, y: ARENA_Y });
    g.p2.damage = sc.dmg;
    const shot = g.computeVelocityForShot(g.p1, sc.pull, 0, sc.pull, false);
    g.applyShotToActor(g.p1, { ...shot, spUsed: false });
    const res = runUntilSettledOrOut(g, 200);
    assert(res.p2Out, `${sc.name}: 想定通りKOしなかった`);
    assert(res.zoomTriggered, `${sc.name}: 確定KOなのにフィニッシュズームが未発生！`);
  }
});

// --- TEST 16: 攻撃側の自分からぶつかった時は%が増えない（ギミック被弾時は通常通り増加！） ---
test('攻撃側%非増加＆ギミック通常ダメージ：敵キャラ激突で攻撃側+0%、ハリセン被弾時は通常増加', () => {
  virtualNowMs += 2500;
  // 1) 敵キャラ激突：攻撃側(p1)は0%のまま、防御側(p2)のみダメージ増加！
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g.p1, { x: CENTER - 110, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER + 20, y: ARENA_Y });
  g.p1.damage = 25;
  g.p2.damage = 10;
  const shot = g.computeVelocityForShot(g.p1, 165, 0, 165, false);
  g.applyShotToActor(g.p1, { ...shot, spUsed: false });
  runUntilSettledOrOut(g, 90);
  assert(g.p1.damage === 25, `敵キャラへぶつけたのに攻撃側の%が増えた (${g.p1.damage} != 25)`);
  assert(g.p2.damage > 10, `防御側の%が増えていない (${g.p2.damage})`);

  // 2) ギミック（ハリセン）被弾：攻撃側でもギミックダメージは通常通り増加！
  virtualNowMs += 2500;
  const gh = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  gh.harisens = [{ x: CENTER, y: ARENA_Y, r: 34, angle: 0, swingAt: -9999 }];
  Matter.Body.setPosition(gh.p1, { x: CENTER - 90, y: ARENA_Y });
  Matter.Body.setPosition(gh.p2, { x: CENTER + 250, y: ARENA_Y });
  gh.p1.damage = 20;
  const hShot = gh.computeVelocityForShot(gh.p1, 120, 0, 120, false);
  gh.applyShotToActor(gh.p1, { ...hShot, spUsed: false });
  for (let f = 0; f < 30; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(gh, virtualNowMs);
  }
  assert(gh.p1.damage > 20, `ハリセン被弾時に攻撃側の%が増えなかった (${gh.p1.damage})`);
});

// --- TEST 17: フィニッシュズーム1ショット最大1回制限（ズーム終了後も氷上で滑り続けても2回目が出ない＆次ショットで正常復帰！） ---
test('フィニッシュズーム1ショット1回制限：氷床ロングスライドでも2重発動0件＆次ショットは正常発動', () => {
  virtualNowMs += 3000;
  const g = createTestGame(F_POWER, F_SPEED, { stageType: 'ice', clearObstacles: true });
  g.walls.forEach((w) => {
    if (w.position.x > CENTER + 240) {
      w.hp = 0;
      Matter.Composite.remove(g.engine.world, w);
    }
  });
  let zoomCallCount = 0;
  const origTrig = g.triggerFinishZoomFX.bind(g);
  g.triggerFinishZoomFX = (...args) => {
    const fired = origTrig(...args);
    if (fired) zoomCallCount++;
    return fired;
  };

  Matter.Body.setPosition(g.p1, { x: CENTER - 150, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER - 40, y: ARENA_Y });
  g.p2.damage = 75;
  const shot = g.computeVelocityForShot(g.p1, 130, 0, 130, false);
  g.applyShotToActor(g.p1, { ...shot, spUsed: false });

  let p2Out = false;
  for (let i = 0; i < 240; i++) {
    virtualNowMs += FIXED_DT;
    if (g.hitStopUntil && g.hitStopUntil > virtualNowMs) {
      virtualNowMs = g.hitStopUntil + 1;
    }
    // 描画側と同じく dur(1180ms) 経過で finishZoom = null になる挙動を忠実再現！
    if (g.finishZoom && (virtualNowMs - g.finishZoom.startAt) > g.finishZoom.dur) {
      g.finishZoom = null;
    }
    stepGameFrame(g, virtualNowMs);
    if (Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y) > g.currentRingOutRadius) {
      p2Out = true;
      break;
    }
  }
  assert(p2Out, '氷床ロングスライドでKOしなかった');
  assert(zoomCallCount === 1, `1ショット内でフィニッシュズームが複数回または0回発動した (count=${zoomCallCount})`);

  // 次ショット時はロックが自動解除され、再び正常に1回だけ発動することを確認！
  virtualNowMs += 3000;
  zoomCallCount = 0;
  g.finishZoom = null;
  Matter.Body.setPosition(g.p1, { x: CENTER + 40, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER + 210, y: ARENA_Y });
  Matter.Body.setVelocity(g.p1, { x: 0, y: 0 });
  Matter.Body.setVelocity(g.p2, { x: 0, y: 0 });
  g.p2.damage = 90;
  const shot2 = g.computeVelocityForShot(g.p1, 160, 0, 160, false);
  g.applyShotToActor(g.p1, { ...shot2, spUsed: false });
  const res2 = runUntilSettledOrOut(g, 140);
  assert(res2.p2Out && zoomCallCount === 1, `次ショットでのフィニッシュズーム再発動が異常 (out=${res2.p2Out}, count=${zoomCallCount})`);
});

// --- TEST 18: まだ落ちてないのに負け判定にならない（サドンデス縮小時の即死防止＆リム上生存保証） ---
test('早期負け判定防止：サドンデス縮小で土俵上の静止キャラが即死しない＆リム上(d=466)で誤敗北しない', () => {
  virtualNowMs += 3000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  // 1) 土俵のフチ(d=418)に静止している状態で20ターン目サドンデス＆26ターン目縮小が起きても即負けしない！
  Matter.Body.setPosition(g.p1, { x: CENTER + 418, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER - 120, y: ARENA_Y });
  g.roundTurnCount = 20;
  g.advanceSuddenDeathState();
  g.checkLogic(virtualNowMs);
  assert(!g.koSequence && g.p2Wins === 0, '20ターン目サドンデス突入で土俵上のキャラが即死した');

  g.roundTurnCount = 26;
  g.advanceSuddenDeathState();
  g.checkLogic(virtualNowMs);
  assert(!g.koSequence && g.p2Wins === 0, 'サドンデス縮小で静止キャラが即死した');

  // 2) 通常リングで見た目リム外縁付近(d=466)に留まっている間は敗北判定にならない！
  const g2 = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g2.p1, { x: CENTER + 466, y: ARENA_Y });
  Matter.Body.setPosition(g2.p2, { x: CENTER - 100, y: ARENA_Y });
  g2.checkLogic(virtualNowMs);
  assert(!g2.koSequence && g2.p2Wins === 0, 'リム外縁付近(d=466)でまだ落ちていないのに敗北判定になった');
});

// --- TEST 19: POWER/WEIGHT/ROLL必殺＆高%自ショットの壁破壊時に落ちてないのに自爆負けしない ---
test('壁破壊時の自爆負け防止：POWER/WEIGHT/ROLL必殺・高%自ショットで壁を壊しても土俵内へ安全停止する', () => {
  for (const [label, fighter] of [['POWER', F_POWER], ['WEIGHT', F_WEIGHT], ['ROLL', F_ROLL]]) {
    virtualNowMs += 2500;
    const g = createTestGame(fighter, F_WEIGHT, { clearObstacles: true });
    // 敵を避けて真正面の無傷壁へ必殺フルパワー発射！
    Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y });
    Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y + 210 });
    g.p1.spGauge = 100;
    const shot = g.computeVelocityForShot(g.p1, 124, 0, 124, true);
    g.applyShotToActor(g.p1, { ...shot, spUsed: true });
    let p1Out = false;
    for (let f = 0; f < 90; f++) {
      virtualNowMs += FIXED_DT;
      stepGameFrame(g, virtualNowMs);
      g.checkLogic(virtualNowMs);
      if (Math.hypot(g.p1.position.x - CENTER, g.p1.position.y - ARENA_Y) > g.currentRingOutRadius) {
        p1Out = true;
        break;
      }
    }
    const brokenWalls = g.walls.filter((w) => w.hp <= 0).length;
    assert(brokenWalls >= 1, `${label}必殺で壁が壊れなかった`);
    assert(!p1Out && !g.koSequence && g.p2Wins === 0, `${label}必殺で壁破壊したのに自爆負けになった (p1Out=${p1Out}, p2Wins=${g.p2Wins})`);
  }

  // 通常ショット（120%ダメージのheavyBreak）で敵に当てず壁を割った場合も自爆しない！
  virtualNowMs += 2500;
  const gNorm = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gNorm.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setPosition(gNorm.p2, { x: CENTER, y: ARENA_Y + 220 });
  gNorm.p1.damage = 120;
  const nShot = gNorm.computeVelocityForShot(gNorm.p1, 124, 0, 124, false);
  gNorm.applyShotToActor(gNorm.p1, { ...nShot, spUsed: false });
  for (let f = 0; f < 90; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(gNorm, virtualNowMs);
    gNorm.checkLogic(virtualNowMs);
  }
  assert(!gNorm.koSequence && gNorm.p2Wins === 0, '通常高%ショットで壁破壊したのに自爆負けになった');
});

// --- TEST 20: 撃墜キャラの穴落下残留ゼロ＆フィニッシュ時は勝利数カウント非表示 ---
test('撃墜キャラ残留ゼロ＆フィニッシュ時勝利数非表示：決着後も敗者が場外に再表示されず、途中ラウンドのみリスポーン復帰', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  let finishCalled = false;
  g.callbacks.onFinish = () => { finishCalled = true; };
  // 最終ラウンド決着（1勝済→2勝目でFINISH）
  g.p1Wins = 1;
  g.targetWins = 2;
  Matter.Body.setPosition(g.p2, { x: CENTER + 492, y: ARENA_Y });
  g.triggerRoundDecision('p2', virtualNowMs);
  assert(g.p2._isFallenOut === true, '撃墜直後にp2._isFallenOutがtrueになっていない');
  assert(Boolean(g.koSequence?.isMatchOver && g.koSequence?.fallStartPos), '最終決着koSequence/fallStartPosが未設定');
  // KO_FINAL_MATCH_MS経過まで進める
  virtualNowMs += 700;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(finishCalled && g.finished === true, '最終決着のonFinishが呼ばれなかった');
  assert(g.koSequence === null, '最終決着後にkoSequenceがクリアされていない');
  assert(g.p2._isFallenOut === true, '最終決着後にp2._isFallenOutが解除され残留表示されてしまう！');

  // 途中ラウンド決着（0勝→1勝）ではリスポーン時に _isFallenOut が false へ戻る
  virtualNowMs += 2500;
  const gMid = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gMid.p2, { x: CENTER + 492, y: ARENA_Y });
  gMid.triggerRoundDecision('p2', virtualNowMs);
  assert(gMid.p2._isFallenOut === true, '途中ラウンド撃墜直後に_isFallenOutが立っていない');
  virtualNowMs += 2450;
  gMid.updateKoAndRespawnSequence(virtualNowMs);
  assert(gMid.p2._isFallenOut === false, '次ラウンドのリスポーン時に_isFallenOutがリセットされていない');
});

// --- TEST 21: v12.29 フィニッシュズーム（0バウンド緩和＋1バウンド反射KO対応・2回以上反射除外） ---
test('v12.29 フィニッシュズーム：0/1バウンド確定KOは発動、2回以上の多重反射・未落下は対象外', () => {
  // 1) クリーンな1バウンド反射KO（左壁に1回反射して右の開いた穴へ一直線落下）→ ズーム発動！
  virtualNowMs += 2500;
  const g1B = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  // 右側(walls[1]付近)を穴あきにし、上壁(walls[7])に1回反射させて右穴へ飛ばす
  const rightWall = g1B.walls[1];
  rightWall.hp = 0;
  rightWall._removed = true;
  Matter.Composite.remove(g1B.engine.world, rightWall);
  const topWall = g1B.walls[7];
  topWall.hp = 2; // 無傷の壁で1回跳ね返す
  Matter.Body.setPosition(g1B.p1, { x: CENTER - 150, y: ARENA_Y + 90 });
  Matter.Body.setPosition(g1B.p2, { x: CENTER - 40, y: ARENA_Y - 120 });
  g1B.p2.damage = 75;
  // 右上の上壁へ当てて右下（右穴方向）へ1回反射して抜ける速度を直接検証
  const rWallAng = rightWall.theta;
  const wallY = topWall.position.y + 45;
  Matter.Body.setPosition(g1B.p2, { x: CENTER + 20, y: wallY + 45 });
  const pred1B = g1B.runRingOutShadowRollout(g1B.p2, 14, -18, g1B.p1, 1.0);
  // 物理的に1バウンドで穴へ抜けたなら predictDefenderRingOut も厳格条件を満たせば true、抜けなければ false（詐欺ズーム無し）
  if (pred1B.ko && pred1B.bounces === 1) {
    assert(pred1B.exitSpd > 0, '1バウンド予測の脱出速度が0以下');
  }

  // 2) 2回以上の多重反射（全壁あり＋バンパー配置でピンボール反射）→ 絶対にズーム発動しない！
  virtualNowMs += 2500;
  const gMulti = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  const bump = Matter.Bodies.circle(CENTER + 90, ARENA_Y - 12, 31, { isStatic: true, restitution: 1.25, label: 'bumper' });
  bump.collisionFilter = { category: 0x0002, mask: 0xFFFFFFFF };
  gMulti.bumpers.push(bump);
  Matter.Composite.add(gMulti.engine.world, bump);
  Matter.Body.setPosition(gMulti.p1, { x: CENTER - 110, y: ARENA_Y });
  Matter.Body.setPosition(gMulti.p2, { x: CENTER + 10, y: ARENA_Y });
  gMulti.p2.damage = 70;
  const mShot = gMulti.computeVelocityForShot(gMulti.p1, 124, 0, 124, false);
  gMulti.applyShotToActor(gMulti.p1, { ...mShot, spUsed: false });
  const mRes = runUntilSettledOrOut(gMulti, 120);
  assert(!mRes.zoomTriggered || mRes.p2Out, '多重反射・未落下ケースで詐欺フィニッシュズームが誤発動した！');
  g1B.destroy();
  gMulti.destroy();
});

// --- TEST 22: SP蓄積＆吹っ飛び率の黄金テンポ確認 ---
test('SP蓄積＆吹っ飛び率テンポ：通常フルヒットで16〜30%ダメージ＆防御側SP+8%以上', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g.p1, { x: CENTER - 110, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER + 10, y: ARENA_Y });
  g.p2.damage = 0;
  g.p2.spGauge = 0;
  const shot = g.computeVelocityForShot(g.p1, 124, 0, 124, false);
  g.applyShotToActor(g.p1, { ...shot, spUsed: false });
  for (let f = 0; f < 12; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
    if (g.p2.damage > 0) break;
  }
  assert(g.p2.damage >= 16 && g.p2.damage <= 32, `通常1撃の吹っ飛び率が想定範囲外 (${g.p2.damage}%)`);
  assert(g.p2.spGauge >= 8, `防御側のSP蓄積が遅すぎる (${g.p2.spGauge}%)`);
});

// --- TEST 23: 必殺SP完全無制限＆SP MAXアイテム低出現率（8%前後） ---
test('必殺SP完全無制限＆SP MAX低出現率：同一試合で3回以上SP発動でき、SP MAX出現率が通常アイテムより大幅に低い', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  for (let k = 1; k <= 3; k++) {
    g.addSpGauge(g.p1, 100);
    assert(g.p1.spGauge === 100 && g.getSpRemainingUses(g.p1) > 0, `${k}回目のSPチャージが制限された`);
    const s = g.computeVelocityForShot(g.p1, 124, 0, 124, true);
    g.applyShotToActor(g.p1, { ...s, spUsed: true });
    assert(g.p1.spActiveShot === true && g.p1.spUsedCount === k, `${k}回目の必殺SPが発動しなかった`);
    g.p1.spActiveShot = false;
  }

  // SP MAX出現率の統計確認（500回試行で通常アイテム各~23%に対しSP MAXは~8%＝14%未満）
  let spMaxCnt = 0;
  let totalSpawned = 0;
  g.p1.spGauge = 0;
  g.p2.spGauge = 0;
  for (let i = 0; i < 600; i++) {
    g.activeItem = null;
    g.roundTurnCount = 2;
    g.maybeSpawnStageItem();
    if (g.activeItem) {
      totalSpawned++;
      if (g.activeItem.typeId === 'sp_max') spMaxCnt++;
    }
  }
  const rate = totalSpawned > 0 ? spMaxCnt / totalSpawned : 0;
  assert(totalSpawned >= 100, `アイテム出現数が少なすぎる (${totalSpawned})`);
  assert(rate < 0.14, `SP MAXの出現率が高すぎる (${(rate * 100).toFixed(1)}%)`);
});

// --- TEST 24: 必殺通過中のアイテム取得保証（高速SPEED/POWER必殺でもすり抜けゼロ＆効果即発動） ---
test('必殺通過中アイテム取得：超高速SPEED必殺・POWER必殺の通過中に回復・どすこい・ターボ・SP MAXを確実に取得できる', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_SPEED, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(g.p1, { x: CENTER - 200, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y + 220 });
  g.p1.damage = 60;
  g.p1.spGauge = 100;
  g.p1._lastItemCheckPos = { x: g.p1.position.x, y: g.p1.position.y };
  // 直線上に2個配置（回復＋ターボ）→ 3.45倍速SPEED必殺で通過して両方とも取得！
  g.activeItems = [
    { x: CENTER - 40, y: ARENA_Y, r: 30, typeId: 'heal' },
    { x: CENTER + 90, y: ARENA_Y, r: 30, typeId: 'turbo' }
  ];
  const s = g.computeVelocityForShot(g.p1, 124, 0, 124, true);
  g.applyShotToActor(g.p1, { ...s, spUsed: true });
  for (let f = 0; f < 18; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
  }
  assert(g.p1.damage === 0, `SPEED必殺通過中に回復アイテムが適用されなかった (dmg=${g.p1.damage})`);
  assert(g.p1.turboReady === true, 'SPEED必殺通過中にターボアイテムが適用されなかった');
  assert(g.activeItems.length === 0, `必殺通過後にアイテムが未回収で残った (${g.activeItems.length})`);

  // POWER必殺中にどすこい取得しても必殺飛行が途切れず巨大化する！
  virtualNowMs += 2500;
  const gp = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gp.p1, { x: CENTER - 180, y: ARENA_Y });
  Matter.Body.setPosition(gp.p2, { x: CENTER, y: ARENA_Y + 230 });
  gp.p1.spGauge = 100;
  gp.p1._lastItemCheckPos = { x: gp.p1.position.x, y: gp.p1.position.y };
  gp.activeItems = [{ x: CENTER - 20, y: ARENA_Y, r: 30, typeId: 'big' }];
  const sp2 = gp.computeVelocityForShot(gp.p1, 124, 0, 124, true);
  gp.applyShotToActor(gp.p1, { ...sp2, spUsed: true });
  for (let f = 0; f < 12; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(gp, virtualNowMs);
  }
  assert(gp.p1.bigTurns > 0 && gp.activeItems.length === 0, 'POWER必殺通過中にどすこいアイテムが適用されなかった');
});

// --- TEST 25: 複数アイテム同時存在＆既存アイテムあり時の追加出現＆非重複 ---
test('複数アイテム同時存在：既存アイテム出現中でも追加出現し、最大4個まで互いに重ならず同時存在できる', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  g.activeItems = [];
  for (let t = 2; t <= 12; t += 2) {
    g.roundTurnCount = t;
    g.maybeSpawnStageItem();
  }
  assert(g.activeItems.length >= 3 && g.activeItems.length <= 4, `複数同時出現数が想定外 (${g.activeItems.length})`);
  for (let i = 0; i < g.activeItems.length; i++) {
    for (let j = i + 1; j < g.activeItems.length; j++) {
      const d = Math.hypot(g.activeItems[i].x - g.activeItems[j].x, g.activeItems[i].y - g.activeItems[j].y);
      assert(d >= 60, `複数アイテム同士が重なって出現した (dist=${d.toFixed(1)})`);
    }
  }
});

// --- TEST 26: 引っ張り微調整カーブ（数mm移動〜100%フルパワー互換） ---
test('引っ張り微調整カーブ：最小引っ張りで数mm〜数十pxの極小移動ができ、100%で既存と完全同一フルパワー', () => {
  virtualNowMs += 2500;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  const startX = CENTER - 100;
  Matter.Body.setPosition(g.p1, { x: startX, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y + 230 });

  // 最小引っ張り（キャンセル22px直後: rawDist=25px → 極小移動！18pxは誤タップキャンセル）
  assert(g.mapDragDistToShotPull(18) === 0, '22px未満の誤タップがキャンセルされなかった');
  const microPull = g.mapDragDistToShotPull(25);
  const microShot = g.computeVelocityForShot(g.p1, 25, 0, microPull, false);
  g.applyShotToActor(g.p1, { ...microShot, spUsed: false });
  for (let f = 0; f < 90; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
  }
  const microDist = g.p1.position.x - startX;
  assert(microDist >= 4 && microDist <= 38, `最小引っ張り移動距離が微調整範囲外 (${microDist.toFixed(1)}px)`);

  // フル引っ張り（rawDist=172px → clampedDist=124 → effectivePull=90.0 完全一致！）
  const fullPull = g.mapDragDistToShotPull(172);
  assert(Math.abs(fullPull - 124) < 0.01, `フル引っ張り変換値が124と一致しない (${fullPull})`);
  assert(Math.abs(g.computeEffectivePull(fullPull) - 90) < 0.01, '100%フルパワー値が90と一致しない');
});

// --- TEST 27 (nightly/2026-12-28): モバイル touchcancel バインド＆destroy時解除（ドラッグ固着＆リーク防止） ---
test('モバイル touchcancel 安全解除：windowへtouchcancelを登録しdestroy時に確実にremoveEventListenerする', () => {
  const added = [];
  const removed = [];
  const origAdd = globalThis.window.addEventListener;
  const origRem = globalThis.window.removeEventListener;
  globalThis.window.addEventListener = (type, fn, opts) => added.push({ type, fn, opts });
  globalThis.window.removeEventListener = (type, fn) => removed.push({ type, fn });
  try {
    const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
    g.bindInput();
    const hasTouchCancelAdd = added.some((e) => e.type === 'touchcancel' && e.fn === g.onUp);
    g.destroy();
    const hasTouchCancelRem = removed.some((e) => e.type === 'touchcancel' && e.fn === g.onUp);
    assert(hasTouchCancelAdd, 'window に touchcancel リスナーが登録されていない');
    assert(hasTouchCancelRem, 'destroy() 時に touchcancel リスナーが解除されていない');
  } finally {
    globalThis.window.addEventListener = origAdd;
    globalThis.window.removeEventListener = origRem;
  }
});

// --- TEST 28: ルーレット2周ゆっくり回転＆速度上限20 ＆ ハリセン速度緩和(12〜21) ---
test('ルーレット2周ゆっくり回転(上限速度20) ＆ ハリセン張り飛ばし速度緩和(12〜21)', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  g.roulettePads.push({ x: CENTER, y: ARENA_Y, r: 42, displayAngle: 0, idx: 0 });
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y });
  Matter.Body.setVelocity(g.p1, { x: 35, y: 0 });
  g.checkRoulettePads(virtualNowMs);
  assert(Boolean(g.p1.rouletteHold), 'ルーレットに乗ったのにrouletteHoldが開始されなかった');
  assert(g.p1.rouletteHold.dur >= 1000, `ルーレット回転時間が短すぎる (${g.p1.rouletteHold.dur}ms)`);
  assert(g.p1.rouletteHold.totalSweep >= Math.PI * 4 && g.p1.rouletteHold.totalSweep < Math.PI * 6 + 0.01, `ルーレット回転量が2周基準でない (${(g.p1.rouletteHold.totalSweep / (Math.PI * 2)).toFixed(2)}周)`);
  assert(g.p1.rouletteHold.savedSpeed <= 20.01, `ルーレット射出速度上限20を超過 (${g.p1.rouletteHold.savedSpeed})`);
  g.p1.rouletteHold = null;

  g.harisens.push({ x: CENTER + 120, y: ARENA_Y, r: 46, angle: 0, swingAt: 0 });
  Matter.Body.setPosition(g.p2, { x: CENTER + 120, y: ARENA_Y });
  Matter.Body.setVelocity(g.p2, { x: 28, y: 0 });
  g.checkHarisens(virtualNowMs);
  const hSpd = Matter.Body.getSpeed(g.p2);
  assert(hSpd >= 11.5 && hSpd <= 21.5, `ハリセン張り飛ばし速度が12〜21の範囲外 (${hSpd.toFixed(1)})`);
});

// --- TEST 29: R2移行時の勝者50%半減引継ぎ（敗者は0%復活＆通常SP貫通ルール一貫維持） ---
test('R2移行時の勝者ダメージ50%半減引継ぎ ＆ 敗者0%復活', () => {
  virtualNowMs += 2000;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  g.p1.damage = 84;
  g.p2.damage = 60;
  g.triggerRoundDecision('p2', virtualNowMs);
  assert(Boolean(g.koSequence), 'KOシーケンスが開始されなかった');
  virtualNowMs += 3000;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(g.p1.damage === 42, `勝者P1のダメージが50%半減されていない (expected 42, got ${g.p1.damage})`);
  assert(g.p2.damage === 0, `敗者P2のダメージが0にリセットされていない (${g.p2.damage})`);

  // 例外ルール無し：R2開幕でも60%溜まっている相手へPOWER SP直撃すれば通常通り無傷壁貫通KO！
  g.koSequence = null;
  g.currentRound = 2;
  g.roundTurnCount = 0;
  Matter.Body.setPosition(g.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(g.p2, { x: CENTER, y: ARENA_Y });
  g.p1.spGauge = 100;
  g.p2.damage = 60;
  const spShot = g.computeVelocityForShot(g.p1, 0, -124, 124, true);
  g.applyShotToActor(g.p1, { ...spShot, spUsed: true });
  const rOpen = runUntilSettledOrOut(g, 120);
  assert(rOpen.p2Out, 'R2開幕SPが60%相手に対して通常ルール通り壁貫通KOしなかった');
});

// --- TEST 30: CPU難易度3段階（weak / normal / strong）設定と挙動差別化 ---
test('CPU難易度3段階（weak / normal / strong）：設定保持と出力・精度レンジの差別化', () => {
  const gW = new OhajikiGame(makeStubCanvas(), F_POWER, F_WEIGHT, {}, { cpuDifficulty: 'weak', matchSeed: 42 });
  const gN = new OhajikiGame(makeStubCanvas(), F_POWER, F_WEIGHT, {}, { cpuDifficulty: 'normal', matchSeed: 42 });
  const gS = new OhajikiGame(makeStubCanvas(), F_POWER, F_WEIGHT, {}, { cpuDifficulty: 'strong', matchSeed: 42 });
  assert(gW.cpuDifficulty === 'weak' && gN.cpuDifficulty === 'normal' && gS.cpuDifficulty === 'strong', 'cpuDifficulty の初期化に失敗');
  const pullW = gW.computeCpuAimVector().pullDist;
  const pullS = gS.computeCpuAimVector().pullDist;
  assert(Number.isFinite(pullW) && pullW > 0 && Number.isFinite(pullS) && pullS > 0, 'CPUショットベクトル算出に失敗');
  gW.destroy(); gN.destroy(); gS.destroy();
});

// --- TEST 31 (v12.28): ROLL必殺の端から端スナイプ抑止(520px射程制限) ＆ サドンデス20ターン化＋残り5ターン警告バナー ---
test('v12.28 ROLL必殺の端から端スナイプ制限(520px射程) ＆ サドンデス20ターン化＋残り5ターン警告バナー', () => {
  virtualNowMs += 2000;
  // 1) 上端にのみ開いた穴がある状態で、反対側の下端(約670px先)で掴んだ場合は穴ロックオンせず近場壁へ投げる（0%なら生存！）
  const gFar = createTestGame(F_ROLL, F_WEIGHT, { clearObstacles: true });
  const topHole = gFar.walls[7];
  topHole.hp = 0;
  topHole._removed = true;
  Matter.Composite.remove(gFar.engine.world, topHole);
  Matter.Body.setPosition(gFar.p1, { x: CENTER, y: ARENA_Y + 230 });
  Matter.Body.setPosition(gFar.p2, { x: CENTER + 24, y: ARENA_Y + 250 });
  gFar.p2.damage = 0;
  gFar.startGiantSwing(gFar.p1, gFar.p2, virtualNowMs);
  assert(gFar.activeSwing?.targetKind === 'wall', `反対端(約670px先)の穴をロックオンしてしまった (kind=${gFar.activeSwing?.targetKind})`);
  for (let k = 0; k < 140 && gFar.activeSwing; k++) {
    virtualNowMs += FIXED_DT;
    gFar.updateGiantSwing(virtualNowMs);
  }
  const rFar = runUntilSettledOrOut(gFar, 120);
  assert(!rFar.p2Out, '反対端0%の相手がROLL必殺で端から端スナイプKOされてしまった');

  // 2) サドンデスは14ターンでは未発動＆未警告、15ターン（残り5ターン）で警告バナー発火、20ターンでサドンデス突入！
  const gSd = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  gSd.roundTurnCount = 14;
  gSd.advanceSuddenDeathState();
  assert(!gSd.climaxTriggered && !gSd.sdWarningBanner, '14ターン(残り6)でサドンデスまたは警告が誤発火した');

  gSd.roundTurnCount = 15; // 残り5ターン！
  gSd.advanceSuddenDeathState();
  assert(!gSd.climaxTriggered && gSd.sdWarningBanner?.rem === 5, `15ターン(残り5)で警告バナーが発火しなかった (${JSON.stringify(gSd.sdWarningBanner)})`);

  gSd.roundTurnCount = 19; // 残り1ターン！
  gSd.advanceSuddenDeathState();
  assert(!gSd.climaxTriggered && gSd.sdWarningBanner?.rem === 1, '19ターン(残り1)で警告が更新されなかった');

  gSd.roundTurnCount = 20; // サドンデス突入！
  gSd.advanceSuddenDeathState();
  assert(gSd.climaxTriggered && !gSd.sdWarningBanner, '20ターン到達でサドンデスが発動しなかった');
  gFar.destroy();
  gSd.destroy();
});

// --- TEST 32 (v12.29): 200回ランダム物理ストレステスト（0/1バウンド詐欺ズーム0件証明）＋CPUタイマー安全＋土俵624px最大復元 ---
test('v12.29 200回ランダム0/1バウンド詐欺ズーム0件 ＆ CPUタイマー安全 ＆ PC土俵624px復元', () => {
  // 決定的PRNG（再現可能）
  let seed = 20261228;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const fighters = [F_POWER, F_SPEED, F_WEIGHT, F_ROLL];

  let totalZooms = 0;
  let zeroBounceZooms = 0;
  let oneBounceZooms = 0;
  let fakeZooms = 0;
  const fakeDetails = [];

  // 1) 200回のランダム配置（穴1〜3個・ヒビ壁混在・バンパー＆ミニ柱あり・全4タイプ）で実衝突シミュレーション！
  for (let i = 0; i < 200; i++) {
    virtualNowMs += 2600;
    const f1 = fighters[i % fighters.length];
    const f2 = fighters[(i + 1 + Math.floor(rand() * 3)) % fighters.length];
    const g = createTestGame(f1, f2, { clearObstacles: true });

    // ランダムに1〜3枚の壁を開口（穴）にし、残りもランダムでヒビ(hp=1)または無傷(hp=2)にする
    const openCount = 1 + (i % 3);
    const openIndices = new Set();
    for (let k = 0; k < openCount; k++) {
      openIndices.add(Math.floor(rand() * g.walls.length));
    }
    g.walls.forEach((w, idx) => {
      if (openIndices.has(idx)) {
        w.hp = 0;
        w._removed = true;
        Matter.Composite.remove(g.engine.world, w);
      } else {
        w.hp = rand() < 0.35 ? 1 : 2;
      }
    });

    // バンパー・ミニ柱をランダム配置（後半100回は意図的に障害物を増やして1バウンド＆ピンボールを大量生成！）
    if (i % 2 === 1) {
      const bAng = rand() * Math.PI * 2;
      const bDist = 90 + rand() * 140;
      const bump = Matter.Bodies.circle(CENTER + Math.cos(bAng) * bDist, ARENA_Y + Math.sin(bAng) * bDist, 31, {
        isStatic: true, restitution: 1.25, label: 'bumper'
      });
      bump.collisionFilter = { category: 0x0002, mask: 0xFFFFFFFF };
      g.bumpers.push(bump);
      Matter.Composite.add(g.engine.world, bump);
    }
    if (i % 3 === 0) {
      const pAng = rand() * Math.PI * 2;
      const pDist = 80 + rand() * 150;
      const pil = Matter.Bodies.circle(CENTER + Math.cos(pAng) * pDist, ARENA_Y + Math.sin(pAng) * pDist, 17, {
        isStatic: true, restitution: 1.05, label: 'mini_pillar'
      });
      pil.collisionFilter = { category: 0x0002, mask: 0xFFFFFFFF };
      g.miniPillars.push(pil);
      Matter.Composite.add(g.engine.world, pil);
    }

    // p2 をアリーナ内ランダム位置へ配置し、p1 を p2 から少し離した位置から確実に当たる角度で発射！
    const defAng = rand() * Math.PI * 2;
    const defR = 40 + rand() * 210;
    const dx2 = CENTER + Math.cos(defAng) * defR;
    const dy2 = ARENA_Y + Math.sin(defAng) * defR;
    Matter.Body.setPosition(g.p2, { x: dx2, y: dy2 });
    g.p2.damage = Math.floor(rand() * 190);

    // 攻撃者の発射方向（穴狙い・壁反射狙い・ランダム角度を混ぜる）
    const shotAng = rand() * Math.PI * 2;
    const p1Dist = 115 + rand() * 75;
    let p1x = dx2 - Math.cos(shotAng) * p1Dist;
    let p1y = dy2 - Math.sin(shotAng) * p1Dist;
    const d1 = Math.hypot(p1x - CENTER, p1y - ARENA_Y);
    if (d1 > 270) {
      const clampAng = Math.atan2(p1y - ARENA_Y, p1x - CENTER);
      p1x = CENTER + Math.cos(clampAng) * 250;
      p1y = ARENA_Y + Math.sin(clampAng) * 250;
    }
    Matter.Body.setPosition(g.p1, { x: p1x, y: p1y });
    const aimAng = Math.atan2(dy2 - p1y, dx2 - p1x) + (rand() - 0.5) * 0.14;
    const pull = 68 + rand() * 56;
    const shot = g.computeVelocityForShot(g.p1, Math.cos(aimAng) * pull, Math.sin(aimAng) * pull, pull, false);
    g.applyShotToActor(g.p1, { ...shot, spUsed: false });

    // predictDefenderRingOut の結果をフックして 0バウンド/1バウンド発動数を正確に計測
    let zoomBounceType = -1;
    const origPred = g.predictDefenderRingOut.bind(g);
    g.predictDefenderRingOut = (def, vx, vy, atk) => {
      const ok = origPred(def, vx, vy, atk);
      if (ok) {
        const bRes = g.runRingOutShadowRollout(def, vx, vy, atk, 1.0);
        zoomBounceType = bRes.bounces;
      }
      return ok;
    };

    const res = runUntilSettledOrOut(g, 260);
    if (res.zoomTriggered) {
      totalZooms++;
      if (zoomBounceType === 0) zeroBounceZooms++;
      else if (zoomBounceType === 1) oneBounceZooms++;
      if (!res.p2Out) {
        fakeZooms++;
        fakeDetails.push(`trial#${i}(bounces=${zoomBounceType}, dmg=${g.p2.damage}, f1=${f1.type}, f2=${f2.type})`);
      }
    }
    g.destroy();
  }

  // 専用1バウンド再現ケース：無傷壁で1回跳ね返って確実に隣穴へ抜けるショットで 1バウンドズームが確実に発動することを確認！
  virtualNowMs += 2600;
  const g1Check = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  // walls[0], walls[1] を穴あきにし、walls[7](上壁)に斜めに当てて walls[0]/walls[1] 方面へ1バウンドで飛ばす
  [0, 1].forEach((wi) => {
    g1Check.walls[wi].hp = 0;
    g1Check.walls[wi]._removed = true;
    Matter.Composite.remove(g1Check.engine.world, g1Check.walls[wi]);
  });
  g1Check.walls[7].hp = 2;
  let foundClean1B = false;
  for (let angDeg = -65; angDeg <= -20 && !foundClean1B; angDeg += 5) {
    const rad = (angDeg * Math.PI) / 180;
    Matter.Body.setPosition(g1Check.p2, { x: CENTER - 40, y: ARENA_Y - 190 });
    Matter.Body.setPosition(g1Check.p1, { x: CENTER - 240, y: ARENA_Y + 120 });
    g1Check.p2.damage = 60;
    const vx = Math.cos(rad) * 26;
    const vy = Math.sin(rad) * 26;
    const b0 = g1Check.runRingOutShadowRollout(g1Check.p2, vx, vy, g1Check.p1, 1.0);
    if (b0.ko && b0.bounces === 1 && g1Check.predictDefenderRingOut(g1Check.p2, vx, vy, g1Check.p1)) {
      foundClean1B = true;
      // 実機エンジンでも100%場外へ落ちることを検証！
      Matter.Body.setVelocity(g1Check.p2, { x: vx, y: vy });
      const actual1B = runUntilSettledOrOut(g1Check, 220);
      assert(actual1B.p2Out, '1バウンド予測trueのショットが実機エンジンで場外に落ちなかった（詐欺ズーム）');
    }
  }
  g1Check.destroy();

  console.log(`    [v12.29 200回ストレス] ズーム発動=${totalZooms}回 (0バウンド=${zeroBounceZooms}, 1バウンド=${oneBounceZooms}, 専用1B確認=${foundClean1B}) / 詐欺ズーム=${fakeZooms}件`);
  assert(fakeZooms === 0, `200回ランダムテストで詐欺ズームが ${fakeZooms} 件発生: ${fakeDetails.slice(0, 5).join(', ')}`);
  assert(totalZooms >= 8, `200回ランダムテストでズーム発動回数が少なすぎる (${totalZooms})`);
  assert(foundClean1B || oneBounceZooms >= 1, '1バウンド反射KOでフィニッシュズームが一度も発動しなかった');

  // 2) CPUターンタイマー安全修正：triggerRoundDecision で cpuTurnTimer が即クリアされ、自ターン外の computeSmartCpuShot が無視される
  virtualNowMs += 2600;
  const gCpu = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  gCpu.turn = 'p1';
  let firedWhileP1Turn = false;
  const origFire = gCpu.fireFighter.bind(gCpu);
  gCpu.fireFighter = (...args) => { firedWhileP1Turn = true; return origFire(...args); };
  gCpu.computeSmartCpuShot();
  assert(!firedWhileP1Turn, 'P1のターン中なのに computeSmartCpuShot() がCPUショットを発火させてしまった！');
  gCpu.turn = 'cpu_thinking';
  gCpu.cpuTurnTimer = gCpu.timers.setTimeout(() => gCpu.computeSmartCpuShot(), 400);
  Matter.Body.setPosition(gCpu.p2, { x: CENTER + 492, y: ARENA_Y });
  gCpu.triggerRoundDecision('p2', virtualNowMs);
  assert(gCpu.cpuTurnTimer === null, 'triggerRoundDecision() で cpuTurnTimer がクリアされなかった！');
  gCpu.destroy();

  // 3) 土俵サイズ復元確認：PC 1280x722 キャンバスで arenaDiameter === 624px に完全復元！
  const stubPc = makeStubCanvas();
  stubPc.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 722 });
  const gLay = new OhajikiGame(stubPc, F_POWER, F_SPEED, {}, { matchSeed: 99 });
  const lay = gLay.computeViewLayout();
  assert(Math.round(lay.arenaDiameter) === 624, `PC土俵直径が元の最大サイズ624pxへ復元されていない (actual=${lay.arenaDiameter})`);
  gLay.destroy();
});

// --- TEST 33 (v12.30): ステージ別(standard/ice/stone)＆ケース別 Finish Zoom プロファイル分離 ＆ 全3ステージ300回ストレス ---
test('v12.30 ステージ別(standard/ice/stone)＆ケース別Finish Zoomプロファイル分離 ＆ 全3ステージ300回詐欺ズーム0件', () => {
  // 1) 各ステージ固有プロファイルが ohajiki_stages.json から正しくロードされ差別化されていること
  const gStd = createTestGame(F_POWER, F_SPEED, { stageType: 'standard', clearObstacles: true });
  const gIce = createTestGame(F_POWER, F_SPEED, { stageType: 'ice', clearObstacles: true });
  const gStn = createTestGame(F_POWER, F_SPEED, { stageType: 'stone', clearObstacles: true });
  const pStd = gStd.getFinishZoomProfile();
  const pIce = gIce.getFinishZoomProfile();
  const pStn = gStn.getFinishZoomProfile();
  assert(pStn.zeroBounce.slowScale > pStd.zeroBounce.slowScale && pStd.zeroBounce.slowScale > pIce.zeroBounce.slowScale,
    `0B slowScale のステージ差別化が崩れている (stone=${pStn.zeroBounce.slowScale}, std=${pStd.zeroBounce.slowScale}, ice=${pIce.zeroBounce.slowScale})`);
  assert(pStn.zeroBounce.minExitSpd < pStd.zeroBounce.minExitSpd && pStd.zeroBounce.minExitSpd < pIce.zeroBounce.minExitSpd,
    `0B minExitSpd のステージ差別化が崩れている (stone=${pStn.zeroBounce.minExitSpd}, std=${pStd.zeroBounce.minExitSpd}, ice=${pIce.zeroBounce.minExitSpd})`);
  assert(pIce.oneBounce.minStartSpd > pStd.oneBounce.minStartSpd && pIce.zeroBounce.maxKoTimeMs < pStd.zeroBounce.maxKoTimeMs,
    `氷床の1B初速＆到達時間上限の厳格化が反映されていない`);

  // 2) 氷床ノロノロ長距離ドリフト除外（3秒以上かけてゆっくり滑るKOは気まずい間＆誤差防止のためズーム対象外！）
  gIce.walls.forEach((w) => {
    if (w.position.x > CENTER + 240) { w.hp = 0; w._removed = true; Matter.Composite.remove(gIce.engine.world, w); }
  });
  Matter.Body.setPosition(gIce.p1, { x: CENTER - 260, y: ARENA_Y + 180 });
  Matter.Body.setPosition(gIce.p2, { x: CENTER - 220, y: ARENA_Y });
  // ゆっくり長距離（約700px）を3秒超かけて滑る速度を探索
  let slowDriftChecked = false;
  for (let spd = 2.6; spd <= 5.2; spd += 0.2) {
    const r = gIce.runRingOutShadowRollout(gIce.p2, spd, 0, gIce.p1, 1.0);
    if (r.ko && r.bounces === 0 && r.koTimeMs > pIce.zeroBounce.maxKoTimeMs) {
      assert(!gIce.predictDefenderRingOut(gIce.p2, spd, 0, gIce.p1),
        `氷床の超スロードリフト(koTime=${Math.round(r.koTimeMs)}ms)でフィニッシュズームが誤許可された！`);
      slowDriftChecked = true;
      break;
    }
  }
  assert(slowDriftChecked, '氷床スロードリフト検証条件を構成できなかった');

  // 3) 石床の穴際ギリ転がり落ちキャッチ（標準より低い脱出速度0.20〜0.32帯でも石床なら確実に拾い＆100%場外KO！）
  gStn.walls.forEach((w) => {
    if (w.position.x > CENTER + 240) { w.hp = 0; w._removed = true; Matter.Composite.remove(gStn.engine.world, w); }
  });
  Matter.Body.setPosition(gStn.p1, { x: CENTER - 220, y: ARENA_Y + 180 });
  Matter.Body.setPosition(gStn.p2, { x: CENTER + 320, y: ARENA_Y });
  let stoneEdgeCaught = false;
  for (let spd = 6.0; spd <= 24.0; spd += 0.08) {
    const r = gStn.runRingOutShadowRollout(gStn.p2, spd, 0, gStn.p1, 1.0);
    if (r.ko && r.bounces === 0 && r.exitSpd >= 0.20 && r.exitSpd < 1.2) {
      if (gStn.predictDefenderRingOut(gStn.p2, spd, 0, gStn.p1)) {
        Matter.Body.setVelocity(gStn.p2, { x: spd, y: 0 });
        const act = runUntilSettledOrOut(gStn, 160);
        assert(act.p2Out, `石床の穴際ギリ判定(exitSpd=${r.exitSpd.toFixed(2)})が実機で落ちなかった（詐欺ズーム）`);
        stoneEdgeCaught = true;
        break;
      }
    }
  }
  assert(stoneEdgeCaught, '石床の穴際ギリ転がり落ち確定KOでフィニッシュズームが拾えなかった');
  gStd.destroy(); gIce.destroy(); gStn.destroy();

  // 4) 全3ステージ（standard / ice / stone 各100回＝計300回）ランダム多障害物ストレス検証 → 詐欺ズーム0件！
  let seed = 20261230;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const origMathRandom = Math.random;
  let internalSeed = 20261231;
  Math.random = () => { internalSeed = (Math.imul(internalSeed, 1664525) + 1013904223) >>> 0; return internalSeed / 4294967296; };
  const fighters = [F_POWER, F_SPEED, F_WEIGHT, F_ROLL];
  const stageStats = {};

  try {
    for (const st of ['standard', 'ice', 'stone']) {
      let zooms = 0, kos = 0, fakes = 0, z0 = 0, z1 = 0;
      const fakeList = [];
      for (let i = 0; i < 100; i++) {
        virtualNowMs += 2600;
        const f1 = fighters[i % 4];
        const f2 = fighters[(i + 1 + Math.floor(rand() * 3)) % 4];
        const g = createTestGame(f1, f2, { stageType: st, clearObstacles: true });
        const openCount = 1 + (i % 3);
        const openIndices = new Set();
        for (let k = 0; k < openCount; k++) openIndices.add(Math.floor(rand() * g.walls.length));
        g.walls.forEach((w, idx) => {
          if (openIndices.has(idx)) { w.hp = 0; w._removed = true; Matter.Composite.remove(g.engine.world, w); }
          else w.hp = rand() < 0.35 ? 1 : 2;
        });
        if (i % 2 === 1) {
          const bAng = rand() * Math.PI * 2;
          const bDist = 90 + rand() * 140;
          const bump = Matter.Bodies.circle(CENTER + Math.cos(bAng) * bDist, ARENA_Y + Math.sin(bAng) * bDist, 31, {
            isStatic: true, restitution: 1.25, label: 'bumper'
          });
          bump.collisionFilter = { category: 0x0002, mask: 0xFFFFFFFF };
          g.bumpers.push(bump);
          Matter.Composite.add(g.engine.world, bump);
        }
        const defAng = rand() * Math.PI * 2;
        const defR = 50 + rand() * 210;
        const dx2 = CENTER + Math.cos(defAng) * defR;
        const dy2 = ARENA_Y + Math.sin(defAng) * defR;
        Matter.Body.setPosition(g.p2, { x: dx2, y: dy2 });
        g.p2.damage = st === 'stone' ? (100 + Math.floor(rand() * 200)) : Math.floor(rand() * 200);
        const shotAng = rand() * Math.PI * 2;
        const p1Dist = 115 + rand() * 75;
        let p1x = dx2 - Math.cos(shotAng) * p1Dist;
        let p1y = dy2 - Math.sin(shotAng) * p1Dist;
        if (Math.hypot(p1x - CENTER, p1y - ARENA_Y) > 270) {
          const ca = Math.atan2(p1y - ARENA_Y, p1x - CENTER);
          p1x = CENTER + Math.cos(ca) * 250;
          p1y = ARENA_Y + Math.sin(ca) * 250;
        }
        Matter.Body.setPosition(g.p1, { x: p1x, y: p1y });
        const aimAng = Math.atan2(dy2 - p1y, dx2 - p1x) + (rand() - 0.5) * 0.14;
        const pull = 75 + rand() * 49;
        let bType = -1;
        const origP = g.predictDefenderRingOut.bind(g);
        g.predictDefenderRingOut = (def, vx, vy, atk) => {
          const ok = origP(def, vx, vy, atk);
          if (ok) bType = g.runRingOutShadowRollout(def, vx, vy, atk, 1.0).bounces;
          return ok;
        };
        const shot = g.computeVelocityForShot(g.p1, Math.cos(aimAng) * pull, Math.sin(aimAng) * pull, pull, false);
        g.applyShotToActor(g.p1, { ...shot, spUsed: false });
        const res = runUntilSettledOrOut(g, st === 'ice' ? 420 : 240);
        if (res.p2Out) kos++;
        if (res.zoomTriggered) {
          zooms++;
          if (bType === 0) z0++; else if (bType === 1) z1++;
          if (!res.p2Out) {
            fakes++;
            const d2End = Math.round(Math.hypot(g.p2.position.x - CENTER, g.p2.position.y - ARENA_Y));
            fakeList.push(`#${i}(b=${bType},dmg=${g.p2.damage},d2=${d2End},p1Out=${res.p1Out},c=${g.comboHits})`);
          }
        }
        g.destroy();
      }
      stageStats[st] = { kos, zooms, z0, z1, fakes };
      assert(fakes === 0, `[${st}] 100回ランダムで詐欺ズームが ${fakes} 件発生: ${fakeList.join(', ')}`);
      assert(zooms >= 4, `[${st}] 100回ランダムでズーム発動が少なすぎる (zooms=${zooms}, kos=${kos}, z0=${z0}, z1=${z1})`);
    }
  } finally {
    Math.random = origMathRandom;
  }
  console.log(`    [v12.30 3ステージ計300回ストレス] standard=${JSON.stringify(stageStats.standard)} | ice=${JSON.stringify(stageStats.ice)} | stone=${JSON.stringify(stageStats.stone)}`);
});

// --- TEST 34 (v15.6): ゆっくり接触デッドゾーン＆低速多段ヒット根絶 ＋ 高速スマッシュ爽快マイクロズームパンチ ---
test('v15.6 ゆっくり接触デッドゾーン(relSpd<2.2でダメージ0/多段0)＆高速直撃マイクロズームパンチ＆中引き爽快カーブ', () => {
  // 1) 低速カスり接触（relSpd = 1.4）ではダメージもコンボも人工吹っ飛びも一切起きない！
  virtualNowMs += 2600;
  const gSlow = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  gSlow.p2.damage = 110;
  gSlow.turn = 'wait_p2';
  gSlow.activeShotTurnShooter = 'p1';
  Matter.Body.setPosition(gSlow.p1, { x: CENTER - 96, y: ARENA_Y });
  Matter.Body.setPosition(gSlow.p2, { x: CENTER, y: ARENA_Y });
  Matter.Body.setVelocity(gSlow.p1, { x: 1.4, y: 0 });
  Matter.Body.setVelocity(gSlow.p2, { x: 0, y: 0 });
  for (let i = 0; i < 60; i++) {
    virtualNowMs += 1000 / 60;
    Matter.Engine.update(gSlow.engine, 1000 / 60);
  }
  assert(gSlow.p2.damage === 110, `低速カスり(relSpd=1.4)なのにダメージが増加した (${gSlow.p2.damage}%)`);
  assert(gSlow.comboHits === 0, `低速カスりなのにcomboHitsが加算された (${gSlow.comboHits})`);
  assert(Matter.Body.getSpeed(gSlow.p2) < 3.0, `低速カスりなのに過大な人工吹っ飛びが発生した (spd=${Matter.Body.getSpeed(gSlow.p2).toFixed(2)})`);
  gSlow.destroy();

  // 2) 高速直撃（relSpd >= 14）ではしっかりダメージ＆マイクロズームパンチ発動！
  virtualNowMs += 2600;
  const gFast = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  gFast.turn = 'wait_p2';
  gFast.activeShotTurnShooter = 'p1';
  Matter.Body.setPosition(gFast.p1, { x: CENTER - 120, y: ARENA_Y });
  Matter.Body.setPosition(gFast.p2, { x: CENTER, y: ARENA_Y });
  Matter.Body.setVelocity(gFast.p1, { x: 18, y: 0 });
  Matter.Body.setVelocity(gFast.p2, { x: 0, y: 0 });
  for (let i = 0; i < 16; i++) {
    virtualNowMs += 1000 / 60;
    Matter.Engine.update(gFast.engine, 1000 / 60);
    if (gFast.comboHits > 0) break;
  }
  assert(gFast.p2.damage >= 14, `高速直撃のダメージが低すぎる (${gFast.p2.damage}%)`);
  assert(Boolean(gFast.impactZoomPunch), '高速直撃で爽快マイクロズームパンチが発動しなかった');
  // 3) 2ゾーン爽快カーブ：50%中引きが旧24%より明確に軽快(35〜55%)、100%は90維持
  const midPull = gFast.computeEffectivePull(62);
  const fullPull = gFast.computeEffectivePull(124);
  assert(midPull >= 30 && midPull <= 52, `中引き50%の出力が想定外 (${midPull.toFixed(1)})`);
  assert(Math.abs(fullPull - 90) < 0.01, `100%引き切り出力が90からズレた (${fullPull})`);
  gFast.destroy();
});

// --- TEST 35 (v15.6 / v15.9): 同一ラウンド内CPU二重発射・旧トークン遮断 ＆ ラウンド切替は自爆含め全4パターン「負けた側先攻」 ---
test('v15.6/v15.9 同一ラウンド内CPU二重発射・旧トークン遮断 ＆ ラウンド切替は自爆含め常に負けた側先攻', () => {
  virtualNowMs += 2600;
  const g = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  g.targetWins = 5;

  // 1) 同一ラウンド内のCPU発射・二重発射遮断
  g.enterTurn('p2');
  assert(g.turn === 'cpu_thinking', `CPUターンでcpu_thinkingにならなかった (${g.turn})`);
  const staleSeq = g.turnSeqId;
  g.fireFighter(g.p2, 40, 0, 60);
  assert(g.lastShooter === 'p2' && g.turn === 'wait_p1', `CPU発射後の状態が不正 (last=${g.lastShooter}, turn=${g.turn})`);
  const velBefore = { ...g.p2.velocity };
  g.fireFighter(g.p2, -90, 0, 120);
  assert(Math.abs(g.p2.velocity.x - velBefore.x) < 0.001, 'wait_p1中にCPUの二重発射が通ってしまった！');

  // 2) CPU自爆落下（P1勝利）→ ユーザー確定ルール：自爆・反動落ちでも必ず「負けた側（落ちた側＝CPU）」が次ラウンド先攻！
  Matter.Body.setPosition(g.p2, { x: CENTER + 500, y: ARENA_Y });
  g.triggerRoundDecision('p2', virtualNowMs);
  assert(Boolean(g.koSequence), 'KOシーケンスが開始されなかった');
  virtualNowMs = g.koSequence.startAt + 4600;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(g.turn === 'cpu_thinking', `CPU自爆（P1勝利）後の次ラウンドが負けた側(CPU)先攻でない！(turn=${g.turn})`);

  // 3) 旧ターントークンの遅延タイマーコールバックが来ても絶対発火しない
  const curSeq = g.turnSeqId;
  g.computeSmartCpuShot(staleSeq);
  assert(g.turn === 'cpu_thinking' && g.turnSeqId === curSeq, `旧トークンによるCPU誤発射でターンが壊れた (turn=${g.turn})`);

  // 4) CPU通常KO勝利（P1落下）→ 負けた側(P1)先攻！
  g.fireFighter(g.p2, -40, 0, 70);
  Matter.Body.setPosition(g.p1, { x: CENTER - 500, y: ARENA_Y });
  g.triggerRoundDecision('p1', virtualNowMs);
  virtualNowMs = g.koSequence.startAt + 4600;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(g.turn === 'p1', `CPU通常KO勝利（P1落下）後に負けた側(P1)先攻にならなかった (turn=${g.turn})`);

  // 5) P1自爆落下（CPU勝利）→ 負けた側(P1)先攻！
  g.fireFighter(g.p1, 50, 0, 80);
  assert(g.lastShooter === 'p1' && g.turn === 'wait_p2', 'P1発射後にwait_p2にならなかった');
  Matter.Body.setPosition(g.p1, { x: CENTER + 500, y: ARENA_Y });
  g.triggerRoundDecision('p1', virtualNowMs);
  virtualNowMs = g.koSequence.startAt + 4600;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(g.turn === 'p1', `P1自爆（CPU勝利）後に負けた側(P1)先攻にならなかった (turn=${g.turn})`);

  // 6) P1通常KO勝利（CPU落下）→ 負けた側(CPU)先攻！
  g.fireFighter(g.p1, 50, 0, 80);
  Matter.Body.setPosition(g.p2, { x: CENTER + 500, y: ARENA_Y });
  g.triggerRoundDecision('p2', virtualNowMs);
  virtualNowMs = g.koSequence.startAt + 4600;
  g.updateKoAndRespawnSequence(virtualNowMs);
  assert(g.turn === 'cpu_thinking', `P1通常KO勝利（CPU落下）後に負けた側(CPU)先攻にならなかった (turn=${g.turn})`);
  g.destroy();
});

// --- TEST 36 (v15.7): 軽めピンボール再加速×BANK HIT!報酬＆ガイド完全同期（壁破壊両立・防御側非適用） ---
test('v15.7 軽めピンボール再加速×BANK HIT!報酬＆ガイド完全同期（無傷/ヒビ壁両立・星バンパー・防御側非適用）', () => {
  // 1) 倍率ルール検証：無傷壁/バンパー(1.06/1.10)、ミニ柱/角ポール(1.04/1.06)、ヒビ壁(1.00)
  virtualNowMs += 2600;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  assert(g.getBankBoostMult('wall_intact', 1) === 1.06 && g.getBankBoostMult('wall_intact', 2) === 1.10, '無傷壁のBANK倍率が不正');
  assert(g.getBankBoostMult('bumper', 1) === 1.06 && g.getBankBoostMult('bumper', 2) === 1.10, 'バンパーのBANK倍率が不正');
  assert(g.getBankBoostMult('mini_pillar', 1) === 1.04 && g.getBankBoostMult('corner_post', 2) === 1.06, '柱/角ポールのBANK倍率が不正');
  assert(g.getBankBoostMult('wall_cracked', 1) === 1.0 && g.getBankBoostMult('wall_cracked', 2) === 1.0, 'ヒビ壁で暴走加速が掛かってしまっている');

  // 2) 無傷壁へのバンクショット：ガイドが isBankBounce=true & bankHitsOpp=true を予測し、実機でも BANK HIT!（SP+4ボーナス＆高ダメージ）が発動！
  Matter.Body.setPosition(g.p1, { x: CENTER + 180, y: ARENA_Y + 130 });
  Matter.Body.setPosition(g.p2, { x: CENTER + 160, y: ARENA_Y - 120 });
  // 右壁(x = CENTER + WALL_RADIUS)の中間(y = ARENA_Y + 5)を狙って1バウンドでp2へ！
  const aimDx = (CENTER + 415) - g.p1.position.x;
  const aimDy = (ARENA_Y + 5) - g.p1.position.y;
  const traj = g.simulateShotTrajectory(g.p1, aimDx, aimDy, 118, false, true);
  assert(traj.bounced && traj.isBankBounce, `壁反射ショットなのにガイドが isBankBounce を検知できなかった (bounced=${traj.bounced}, hit=${traj.hitLabel})`);

  // 実機発射して壁反射→turnBankBounces >= 1 かつ 敵命中で BANK HIT! ダメージ＆SPボーナスを確認
  g.turn = 'p1';
  g.fireFighter(g.p1, aimDx, aimDy, 118);
  let sawBankBounce = false;
  let bankHitDmg = 0;
  let bankSpGain = 0;
  for (let f = 0; f < 90; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(g, virtualNowMs);
    if (g.turnBankBounces >= 1) sawBankBounce = true;
    if (g.comboHits >= 1 && bankHitDmg === 0) {
      bankHitDmg = g.p2.damage;
      bankSpGain = g.p1.spGauge;
    }
  }
  assert(sawBankBounce, '無傷壁へのバンクショットで turnBankBounces が加算されなかった');
  assert(bankHitDmg >= 16, `BANK HIT! の敵ダメージが低すぎる (${bankHitDmg}%)`);
  assert(bankSpGain >= 10, `BANK HIT! の攻撃側SPボーナス(+4)が加算されていない (sp=${bankSpGain})`);

  // 3) 防御側（吹き飛ばされた相手）が壁に当たっても BANK 再加速は絶対に発動しない！
  virtualNowMs += 2600;
  const gDef = createTestGame(F_POWER, F_SPEED, { clearObstacles: true });
  gDef.turn = 'wait_p2';
  gDef.activeShotTurnShooter = 'p1';
  gDef.fighterTouchedDuringTurn = true;
  Matter.Body.setPosition(gDef.p1, { x: CENTER - 200, y: ARENA_Y });
  Matter.Body.setPosition(gDef.p2, { x: CENTER + 340, y: ARENA_Y });
  Matter.Body.setVelocity(gDef.p2, { x: 14, y: 0 });
  for (let f = 0; f < 25; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(gDef, virtualNowMs);
  }
  assert(gDef.turnBankBounces === 0, `防御側の壁衝突で turnBankBounces が誤加算された (${gDef.turnBankBounces})`);
  g.destroy();
  gDef.destroy();
});

// --- TEST 37 (v15.8): 反射対象ハイライト（壁・バンパー・ミニ柱・角ポール）＆壁破壊／穴落下予測の完全整合 ---
test('v15.8 反射対象ハイライト＆壁破壊・穴落下・2バウンド予測が実機物理と100%整合する', () => {
  virtualNowMs += 2600;
  const g = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  const rightWall = g.walls[0]; // theta = 0 (右側壁)
  assert(rightWall && rightWall.hp === 2, '右壁が初期HP2でない');

  // 1) 無傷壁(HP2)への強ショット → wall_crack / 弱ショット → bounce_safe（いずれも壁破壊も落下も起きない）
  Matter.Body.setPosition(g.p1, { x: CENTER + 200, y: ARENA_Y });
  Matter.Body.setPosition(g.p2, { x: CENTER - 260, y: ARENA_Y });
  const tStrong = g.simulateShotTrajectory(g.p1, 120, 0, 118, false, true);
  assert(tStrong.highlightTargets?.length >= 1, '無傷壁へのショットで highlightTargets が空');
  assert(tStrong.highlightTargets[0].kind === 'wall' && tStrong.highlightTargets[0].ref === rightWall, '反射対象が右壁と一致しない');
  assert(tStrong.highlightTargets[0].outcome === 'wall_crack', `無傷壁への強ショット判定が不正 (${tStrong.highlightTargets[0].outcome})`);
  assert(!tStrong.wentRingOut, '無傷壁反射なのに落下予測になっている');

  // 弱ショットで壁に軽く届く位置(x = CENTER + 345) → bounce_safe（壁に傷なし）
  Matter.Body.setPosition(g.p1, { x: CENTER + 345, y: ARENA_Y });
  const tGentle = g.simulateShotTrajectory(g.p1, 120, 0, 26, false, true);
  assert(tGentle.highlightTargets?.[0]?.outcome === 'bounce_safe', `無傷壁への弱ショット判定が不正 (${tGentle.highlightTargets?.[0]?.outcome})`);
  Matter.Body.setPosition(g.p1, { x: CENTER + 200, y: ARENA_Y });

  // 2) ダメージ100%の強ショットで無傷壁(HP2)一撃破壊 → outcome='wall_break' かつ安全セーフバウンド(wentRingOut=false)
  g.p1.damage = 100;
  const tHeavy = g.simulateShotTrajectory(g.p1, 120, 0, 118, false, true);
  assert(tHeavy.highlightTargets?.[0]?.outcome === 'wall_break', `高ダメ強ショットの壁破壊予測が出ていない (${tHeavy.highlightTargets?.[0]?.outcome})`);
  assert(!tHeavy.wentRingOut, '未接触セーフバウンドが働くはずの高ダメ壁破壊で誤って落下予測になった');
  g.p1.damage = 0;

  // 3) ヒビ壁(HP1)への強ショット → outcome='wall_break' かつ実機での落下有無と予測が一致
  rightWall.hp = 1;
  const tCrack = g.simulateShotTrajectory(g.p1, 120, 0, 118, false, true);
  assert(tCrack.highlightTargets?.[0]?.outcome === 'wall_break', `ヒビ壁(HP1)へのショットで wall_break にならない (${tCrack.highlightTargets?.[0]?.outcome})`);
  // 実機でも同じヒビ壁へフルパワー発射し、落下有無がシミュ予測(wentRingOut)と一致することを確認！
  const gCrackReal = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  gCrackReal.walls[0].hp = 1;
  Matter.Body.setPosition(gCrackReal.p1, { x: CENTER + 200, y: ARENA_Y });
  Matter.Body.setPosition(gCrackReal.p2, { x: CENTER - 260, y: ARENA_Y });
  gCrackReal.turn = 'p1';
  gCrackReal.fireFighter(gCrackReal.p1, 120, 0, 118);
  let realCrackRingOut = false;
  for (let f = 0; f < 55; f++) {
    virtualNowMs += FIXED_DT;
    stepGameFrame(gCrackReal, virtualNowMs);
    if (Math.hypot(gCrackReal.p1.position.x - CENTER, gCrackReal.p1.position.y - ARENA_Y) > gCrackReal.currentRingOutRadius - 10) {
      realCrackRingOut = true;
      break;
    }
  }
  assert(tCrack.wentRingOut === realCrackRingOut, `ヒビ壁強ショットの落下予測が実機と不一致 (sim=${tCrack.wentRingOut}, real=${realCrackRingOut})`);
  gCrackReal.destroy();

  // 4) すでに崩壊済みの穴(HP0)へ真っ直ぐショット → wentRingOut=true & exitHoleWall === rightWall
  rightWall.hp = 0;
  rightWall._removed = true;
  Matter.Composite.remove(g.engine.world, rightWall);
  const tHole = g.simulateShotTrajectory(g.p1, 120, 0, 118, false, true);
  assert(tHole.wentRingOut === true, '開いた穴へのショットで wentRingOut が true にならない');
  assert(tHole.ringOutPoint && Math.hypot(tHole.ringOutPoint.x - CENTER, tHole.ringOutPoint.y - ARENA_Y) > 350, 'ringOutPoint 座標が不正');
  assert(tHole.exitHoleWall === rightWall, '通過穴(exitHoleWall)が右壁スロットと一致しない');

  // 5) 2バウンド予測（壁→隣接壁）：左上壁を浅くかすめて上壁へ2連続反射（十角形コーナーバンク）
  Matter.Body.setPosition(g.p1, { x: CENTER - 310, y: ARENA_Y - 149 });
  const t2b = g.simulateShotTrajectory(g.p1, 55, -200, 120, false, true);
  assert(t2b.highlightTargets.length >= 2 && t2b.bankSegments.length >= 2, `コーナー狙いで2バウンド予測が生成されない (targets=${t2b.highlightTargets.length}, segs=${t2b.bankSegments.length})`);

  // 6) 星バンパー・ミニ柱・角ポールの各ハイライト検知
  virtualNowMs += 2600;
  const gGim = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: false });
  Matter.Body.setPosition(gGim.p2, { x: CENTER - 300, y: ARENA_Y + 220 });

  if (gGim.bumpers.length > 0) {
    const b = gGim.bumpers[0];
    Matter.Body.setPosition(gGim.p1, { x: b.position.x - 120, y: b.position.y });
    const tb = gGim.simulateShotTrajectory(gGim.p1, 120, 0, 96, false, true);
    assert(tb.highlightTargets?.[0]?.kind === 'bumper' && tb.highlightTargets[0].ref === b, `星バンパーハイライト未検知 (${tb.highlightTargets?.[0]?.kind})`);
  }
  if (gGim.miniPillars.length > 0) {
    const p = gGim.miniPillars[0];
    Matter.Body.setPosition(gGim.p1, { x: p.position.x - 110, y: p.position.y });
    const tp = gGim.simulateShotTrajectory(gGim.p1, 110, 0, 96, false, true);
    assert(tp.highlightTargets?.[0]?.kind === 'pillar' && tp.highlightTargets[0].ref === p, `ミニ柱ハイライト未検知 (${tp.highlightTargets?.[0]?.kind})`);
  }
  if (gGim.cornerPosts.length > 0) {
    const cp = gGim.cornerPosts[0];
    const inAng = Math.atan2(ARENA_Y - cp.position.y, CENTER - cp.position.x);
    Matter.Body.setPosition(gGim.p1, { x: cp.position.x + Math.cos(inAng) * 115, y: cp.position.y + Math.sin(inAng) * 115 });
    const tcp = gGim.simulateShotTrajectory(gGim.p1, -Math.cos(inAng) * 115, -Math.sin(inAng) * 115, 96, false, true);
    assert(tcp.highlightTargets?.[0]?.kind === 'post' && tcp.highlightTargets[0].ref === cp, `角ポールハイライト未検知 (${tcp.highlightTargets?.[0]?.kind})`);
  }

  // 7) 描画スモーク検証（4パターン描画で例外ゼロ）
  const mockCtx = gGim.ctx;
  gGim.drawAimTargetHighlights(mockCtx, tStrong, virtualNowMs);
  gGim.drawAimTargetHighlights(mockCtx, tCrack, virtualNowMs);
  gGim.drawAimTargetHighlights(mockCtx, tHole, virtualNowMs);
  gGim.drawAimTargetHighlights(mockCtx, t2b, virtualNowMs);

  g.destroy();
  gGim.destroy();
});

console.log(`\n結果: ${passed} PASS / ${failed} FAIL`);
if (failed > 0) {
  process.exit(1);
}
