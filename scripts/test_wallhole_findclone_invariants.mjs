/**
 * GAME 04（カベ穴シルエット抜け）＆ GAME 05（増殖！ニセモノキャラさがし）自動回帰テスト
 *
 * 実コード（src/game_wallhole.js / src/game_findclone.js）を Node.js で直接実行し、
 * ポーズ一時停止・2Pローカル対戦・同キャラ偽物回避・二重得点防止・狭幅HUD描画のデグレードを自動検出します。
 */

function makeStubCtx() {
  return new Proxy(
    {
      save() {}, restore() {}, clearRect() {}, fillRect() {}, strokeRect() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
      ellipse() {}, roundRect() {}, rect() {}, clip() {}, fill() {}, stroke() {},
      bezierCurveTo() {}, translate() {}, rotate() {}, scale() {}, setTransform() {}, setLineDash() {},
      drawImage() {}, fillText() {}, strokeText() {},
      measureText(txt) { return { width: String(txt || '').length * 10 }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createLinearGradient() { return { addColorStop() {} }; },
      getImageData(_x, _y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {}
    },
    { get(t, p) { return p in t ? t[p] : () => {}; } }
  );
}

function makeStubCanvas(w = 360, h = 640) {
  return {
    width: w,
    height: h,
    clientWidth: w,
    clientHeight: h,
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; },
    getContext() { return makeStubCtx(); }
  };
}

globalThis.window = globalThis.window || {
  devicePixelRatio: 1,
  innerWidth: 360,
  innerHeight: 640,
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
      addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}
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

let virtualNowMs = 50000;
const origPerf = globalThis.performance;
Object.defineProperty(globalThis, 'performance', {
  configurable: true,
  value: {
    now: () => virtualNowMs,
    timeOrigin: origPerf?.timeOrigin || Date.now()
  }
});

const { WallHoleGame } = await import('../src/game_wallhole.js');
const { FindCloneGame } = await import('../src/game_findclone.js');

const hull = [
  { x: 0, y: -0.85 },
  { x: 0.55, y: 0 },
  { x: 0.45, y: 0.85 },
  { x: -0.45, y: 0.85 },
  { x: -0.55, y: 0 }
];
const makeF = (id, title) => ({ id, title, stats: { weight: 65, power: 65, speed: 65, spin: 65 }, hull });

let pass = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  [PASS] ${name}`);
  } else {
    failures.push(`${name}${detail ? ` -> ${detail}` : ''}`);
    console.error(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

console.log('=== GAME 04（カベ穴）＆ GAME 05（ニセモノさがし）自動回帰テスト ===');

// --- GAME 04 Tests ---
{
  const cv = makeStubCanvas(360, 640);
  const f1 = makeF('f1', 'テスト1P');
  const f2 = makeF('f2', 'テスト2P');
  let finishedRes = null;
  const g = new WallHoleGame(
    cv,
    f1,
    f2,
    {
      onTurn() {},
      onFinish: (t, win) => { finishedRes = { t, win }; }
    },
    { isLocal2P: true, wallholeWalls: 4, wallholeSpeed: 'fast', matchSeed: 4242 }
  );
  g.unlockAfterGo();
  // 1) 一時停止中は操作無効＆再開後に正常動作
  g.setPaused(true);
  const yBefore = g.lanes.p1.y;
  g.adjustLane('p1', 30, 0.3);
  const blockedWhilePaused = g.lanes.p1.y === yBefore;
  virtualNowMs += 3000;
  g.setPaused(false);
  g.adjustLane('p1', 20, 0.2);
  const movedAfterResume = g.lanes.p1.y !== yBefore;

  // 2) ローカル2P同時マルチタッチ：1Pと2Pが互いにレーンを乗っ取らない
  g.render(virtualNowMs);
  g.onDown({
    cancelable: true,
    preventDefault() {},
    touches: [{ identifier: 1, clientX: 120, clientY: 160 }, { identifier: 2, clientX: 120, clientY: 500 }],
    changedTouches: [{ identifier: 1, clientX: 120, clientY: 160 }, { identifier: 2, clientX: 120, clientY: 500 }]
  });
  const lockOk = g.activeDrags.get(1)?.targetKey === 'p1' && g.activeDrags.get(2)?.targetKey === 'p2';
  // 1Pの指を画面下半分までドラッグしてもp1レーンのみ動く（2Pを乗っ取らない！）
  const p2Before = g.lanes.p2.y;
  g.onMove({
    cancelable: true,
    preventDefault() {},
    touches: [{ identifier: 1, clientX: 140, clientY: 540 }],
    changedTouches: [{ identifier: 1, clientX: 140, clientY: 540 }]
  });
  const noHijack = g.lanes.p2.y === p2Before;
  g.onUp({ changedTouches: [{ identifier: 1 }, { identifier: 2 }] });

  // 3) ハート差勝敗が getMatchResultSummary().p1Won に正確に反映される
  g.lanes.p1.passed = 3;
  g.lanes.p2.passed = 3;
  g.lanes.p1.hearts = 1;
  g.lanes.p2.hearts = 3;
  const summary = g.getMatchResultSummary();
  g.finishMatch();
  const heartTieBreakOk = summary.p1Won === false && finishedRes?.win === false;

  // 4) 狭幅320px＆PC1280px描画で例外ゼロ
  let renderOk = true;
  for (const [w, h] of [[320, 568], [390, 844], [1280, 840]]) {
    cv.width = w; cv.height = h; cv.clientWidth = w; cv.clientHeight = h;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h });
    try { g.render(virtualNowMs); } catch (_) { renderOk = false; }
  }
  g.destroy();

  check(
    'GAME 04 カベ穴：一時停止ブロック＋マルチタッチ2Pレーン独立＋ハート差勝敗整合＋狭幅描画OK',
    blockedWhilePaused && movedAfterResume && lockOk && noHijack && heartTieBreakOk && renderOk,
    `pause=${blockedWhilePaused}/${movedAfterResume}, lock=${lockOk}, noHijack=${noHijack}, tieBreak=${heartTieBreakOk}, render=${renderOk}`
  );
}

// --- GAME 05 Tests ---
{
  const fSame = makeF('same_id', '同キャラ');
  const cv = makeStubCanvas(360, 640);
  const gSame = new FindCloneGame(
    cv,
    fSame,
    fSame,
    { onTurn() {}, onFinish() {} },
    { findcloneTargetWins: 5, findcloneCrowd: 'chaos', matchSeed: 9001 }
  );
  // 1) 1Pと2Pが同一キャラでも判別不能な 'other_char' 偽物が一切生成されない！
  const identicalFakeCount = gSame.crowd.filter((c) => !c.isReal && c.fakeType === 'other_char').length;
  // 2) 全エンティティに最低速度が確保されている（静止棒立ちゼロ）
  const minSpd = Math.min(...gSame.crowd.map((c) => Math.hypot(c.vx, c.vy)));
  // 3) 狭幅320px × 5本先取でも描画エラーなし
  let renderOk = true;
  for (const [w, h] of [[320, 568], [390, 844], [1280, 840]]) {
    cv.width = w; cv.height = h; cv.clientWidth = w; cv.clientHeight = h;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h });
    try { gSame.render(virtualNowMs); } catch (_) { renderOk = false; }
  }
  gSame.destroy();

  check(
    'GAME 05 ニセモノさがし：同キャラ時の無差別偽物ゼロ＋全キャラ最低速度保証＋5本先取狭幅描画OK',
    identicalFakeCount === 0 && minSpd >= 0.70 && renderOk,
    `identicalFakes=${identicalFakeCount}, minSpd=${minSpd.toFixed(2)}, render=${renderOk}`
  );
}

{
  // 4) 1フレーム隙間での二重得点防止（inRoundReveal ガード）＆ ローカル2Pで2Pが確実に得点できる！
  const cv = makeStubCanvas(720, 620);
  const f1 = makeF('fa', 'キャラA');
  const f2 = makeF('fb', 'キャラB');
  const g2p = new FindCloneGame(
    cv,
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: true, findcloneTargetWins: 3, matchSeed: 1234 }
  );
  g2p.running = true;
  g2p.unlockAfterGo();
  g2p.render(virtualNowMs);
  const v = g2p.lastView;
  // 2Pエリア（下半分）の本物をタップして2Pに1点入るか検証！
  const clientX = v.originX + g2p.realEntityP2.x * v.scale;
  const clientY = v.originY + g2p.realEntityP2.y * v.scale;
  g2p.onDown({ clientX, clientY });
  const p2Scored = g2p.p2Wins === 1 && g2p.p1Wins === 0;
  // roundRevealUntil 経過直後（setupRound 発火前）にもう一度タップしても二重得点しない！
  virtualNowMs = g2p.roundRevealUntil + 5;
  g2p.onDown({ clientX, clientY });
  const noDoubleScore = g2p.p2Wins === 1;
  g2p.destroy();

  check(
    'GAME 05 ニセモノさがし：ローカル2P上下分割で2P得点可能＋ラウンド切替隙間の二重得点防止',
    p2Scored && noDoubleScore,
    `p2Scored=${p2Scored} (p2Wins=${g2p.p2Wins}), noDouble=${noDoubleScore}`
  );
}

console.log(`\n結果: ${pass} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
