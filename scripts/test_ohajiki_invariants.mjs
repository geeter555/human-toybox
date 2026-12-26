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
      if (typeof f._pendingPostStepAngVel === 'number') {
        Matter.Body.setAngularVelocity(f, f._pendingPostStepAngVel);
        f._pendingPostStepAngVel = null;
      }
    }
    game.checkSpGimmickSmash(nowMs);
    if (game.pendingBodyRemovals.length > 0) {
      game.pendingBodyRemovals.splice(0).forEach((rm) => {
        try { Matter.Composite.remove(game.engine.world, rm); } catch (_) {}
      });
    }
    if (performance.now() <= (game.hitStopUntil || 0)) break;
  }
  if (performance.now() <= (game.hitStopUntil || 0)) return;
  game.applyQuickBrakingIfSlow(nowMs);
  game.checkMochiPads(nowMs);
  game.checkRoulettePads(nowMs);
  game.updateRouletteHolds(nowMs);
  game.checkHarisens(nowMs);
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

// --- TEST 1: WEIGHT 金剛アーマー（通常MAXショット被弾でも25%吹っ飛びで鉄壁耐え＆詐欺ズームなし！） ---
test('WEIGHT 金剛アーマー：通常フルパワー被弾で真の25%吹っ飛び（未発動時より大幅軽減＋場外しない＋詐欺ズームなし）', () => {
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
  assert(armorRes.maxDefSpd <= normalRes.maxDefSpd * 0.35, `アーマー吹っ飛び速度が大きすぎる (armor=${armorRes.maxDefSpd.toFixed(1)} vs normal=${normalRes.maxDefSpd.toFixed(1)})`);
  assert(armorRes.endDmg - 75 <= 10, `アーマー被弾ダメージ軽減が効いていない (+${armorRes.endDmg - 75}%)`);
});

// --- TEST 2: WEIGHT 金剛アーマー（POWER必殺直撃でも25%吹っ飛びで耐え切る） ---
test('WEIGHT 金剛アーマー：POWER必殺ショット直撃でも場外せず25%ダメージ＆速度に軽減', () => {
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
  assert(g.p2.damage - 50 <= 22, `WEIGHTアーマーの必殺ダメージ軽減が弱い (+${g.p2.damage - 50}%)`);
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
    // わざと中心からズレた位置で掴み、さらに穴との直線上にバンパーともち床を配置！
    const hx = CENTER + Math.cos(holeWall.theta) * 426;
    const hy = ARENA_Y + Math.sin(holeWall.theta) * 426;
    const grabX = CENTER + 145;
    const grabY = ARENA_Y + 110;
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

// --- TEST 4: POWER 必殺 黄金バランス（35%以上は無傷壁ブチ抜きKO、20%は壁破壊＋崖際セーフ＆ズーム無し） ---
test('POWER 必殺：35%以上は無傷壁ブチ抜きKO＋フィニッシュズーム、20%は崖際セーフ＋ズーム無し', () => {
  // 40% → KO
  const gKO = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gKO.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(gKO.p2, { x: CENTER, y: ARENA_Y });
  gKO.p1.spGauge = 100;
  gKO.p2.damage = 40;
  const s1 = gKO.computeVelocityForShot(gKO.p1, 0, -124, 124, true);
  gKO.applyShotToActor(gKO.p1, { ...s1, spUsed: true });
  const rKO = runUntilSettledOrOut(gKO, 120);
  assert(rKO.p2Out, 'POWER必殺(40%)で無傷壁をブチ抜けなかった');
  assert(rKO.zoomTriggered, 'POWER必殺(40%)の確定KOでフィニッシュズームが出なかった');

  // 20% → 壁破壊＋崖際セーフ（ズーム誤発動ゼロ！）
  const gSave = createTestGame(F_POWER, F_WEIGHT, { clearObstacles: true });
  Matter.Body.setPosition(gSave.p1, { x: CENTER, y: ARENA_Y + 140 });
  Matter.Body.setPosition(gSave.p2, { x: CENTER, y: ARENA_Y });
  gSave.p1.spGauge = 100;
  gSave.p2.damage = 20;
  const s2 = gSave.computeVelocityForShot(gSave.p1, 0, -124, 124, true);
  gSave.applyShotToActor(gSave.p1, { ...s2, spUsed: true });
  const rSave = runUntilSettledOrOut(gSave, 120);
  assert(!rSave.p2Out, 'POWER必殺(20%)で序盤なのに即死してしまった');
  assert(!rSave.zoomTriggered, 'POWER必殺(20%)崖際セーフなのにフィニッシュズームが詐欺発動した！');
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
    const res = runUntilSettledOrOut(g, 130);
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

console.log(`\n結果: ${passed} PASS / ${failed} FAIL`);
if (failed > 0) {
  process.exit(1);
}
