/**
 * ぐらぐらバランスタワー（GAME 02）物理・袋シャッフル・シーソー・直列演出 自動回帰テスト
 *
 * 実コード（src/game_bridge.js の KumitaisoBridgeGame 本番クラス＋Planck.js Box2D）を
 * Node.js 上で直接実行し、改修時のデグレードを自動検出します。
 */

function makeStubCtx() {
  return new Proxy(
    {
      save() {}, restore() {}, clearRect() {}, fillRect() {}, strokeRect() {},
      beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {},
      ellipse() {}, roundRect() {}, rect() {}, clip() {}, fill() {}, stroke() {},
      translate() {}, rotate() {}, scale() {}, setTransform() {}, setLineDash() {},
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

function makeStubCanvas(w = 720, h = 720) {
  return {
    width: w, height: h, style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; },
    getContext() { return makeStubCtx(); }
  };
}

globalThis.window = globalThis.window || {
  devicePixelRatio: 1, innerWidth: 1280, innerHeight: 840,
  addEventListener() {}, removeEventListener() {},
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

let virtualNowMs = 20000;
const origPerf = globalThis.performance;
Object.defineProperty(globalThis, 'performance', {
  configurable: true,
  value: {
    now: () => virtualNowMs,
    timeOrigin: origPerf?.timeOrigin || Date.now()
  }
});

const { KumitaisoBridgeGame } = await import('../src/game_bridge.js');

function makeFighter(id, title) {
  return {
    id,
    title,
    stats: { weight: 68, power: 68, speed: 67, spin: 67 },
    hull: [
      { x: 0, y: -0.9 },
      { x: 0.65, y: -0.25 },
      { x: 0.6, y: 0.85 },
      { x: -0.6, y: 0.85 },
      { x: -0.65, y: -0.25 }
    ]
  };
}

const ROSTER_5 = [
  makeFighter('f1', 'キャラ1'),
  makeFighter('f2', 'キャラ2'),
  makeFighter('f3', 'キャラ3'),
  makeFighter('f4', 'キャラ4'),
  makeFighter('f5', 'キャラ5')
];

function createTowerGame(opts = {}) {
  const roster = opts.rosterPool || ROSTER_5;
  const g = new KumitaisoBridgeGame(
    makeStubCanvas(720, 720),
    roster[0],
    roster[1] || roster[0],
    opts.callbacks || {},
    {
      bridgeStage: opts.bridgeStage || 'standard',
      bridgeSizeMode: opts.bridgeSizeMode || 'normal',
      bridgeWindMode: opts.bridgeWindMode || 'off',
      bridgeTurnSec: opts.bridgeTurnSec ?? 20,
      cpuDifficulty: opts.cpuDifficulty || 'normal',
      rosterPool: roster,
      matchSeed: opts.matchSeed || 246810
    }
  );
  g.running = true;
  g.readyLocked = false;
  g.coinToss = null;
  g.turnOwner = 'p1';
  g.turnInputUnlockAt = virtualNowMs - 10;
  g.turnStartAt = virtualNowMs;
  return g;
}

function stepTowerFrames(game, frames = 220) {
  const dt = 1 / 60;
  const subDt = dt / 3;
  for (let i = 0; i < frames; i++) {
    virtualNowMs += 1000 / 60;
    for (let s = 0; s < 3; s++) {
      if (game.stageMode === 'seesaw' && game.pedestalBody) {
        const ang = game.pedestalBody.getAngle();
        const angVel = game.pedestalBody.getAngularVelocity();
        const restoringTorque = -(ang * 52.0 + ang * ang * ang * 210.0) - angVel * 20.0;
        game.pedestalBody.applyTorque(restoringTorque, true);
      }
      for (const h of game.stackedHumans) {
        const v = h.body.getLinearVelocity();
        if (v.y > 7.6) h.body.setLinearVelocity({ x: v.x, y: 7.6 });
      }
      game.world.step(subDt, 12, 8);
      game.applyLandingCushionPostStep();
    }
    game.syncBodiesToPixelState();
    if (!game.finished) {
      game.checkCollapseOrNextTurn(virtualNowMs);
    }
    if (game.finished || !game.waitingSettle) break;
  }
}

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

console.log('=== ぐらぐらバランスタワー 物理・袋シャッフル・直列演出 自動回帰テスト ===');

test('1体ピック時：選択した1体のみが全ターン確実に降ってくる', () => {
  const onlyF3 = [ROSTER_5[2]];
  const g = createTowerGame({ rosterPool: onlyF3 });
  for (let i = 0; i < 6; i++) {
    const picked = g.pickNextDropFighter(i % 2 === 0 ? 'p1' : 'p2');
    assert(picked.id === 'f3', `1体ピックなのに別キャラが出た (${picked?.id})`);
  }
  g.destroy();
});

test('最大5体ピック：完全ランダム選出（連続同一キャラ発生あり＋全キャラ出現＋同シード再現性）', () => {
  const g1 = createTowerGame({ rosterPool: ROSTER_5, matchSeed: 246810 });
  const g2 = createTowerGame({ rosterPool: ROSTER_5, matchSeed: 246810 });
  const seq1 = [];
  const seq2 = [];
  let hasConsecutive = false;
  for (let i = 0; i < 60; i++) {
    const a = g1.pickNextDropFighter(i % 2 === 0 ? 'p1' : 'p2').id;
    const b = g2.pickNextDropFighter(i % 2 === 0 ? 'p1' : 'p2').id;
    if (i > 0 && a === seq1[i - 1]) hasConsecutive = true;
    seq1.push(a);
    seq2.push(b);
  }
  const uniq = new Set(seq1);
  assert(uniq.size === 5, `60回抽選で5体全員が登場しなかった (${[...uniq].join(',')})`);
  assert(hasConsecutive, `完全ランダム仕様なのに60回連続して同一キャラ連続が1回も起きなかった`);
  assert(seq1.join(',') === seq2.join(','), `同一シードでオンライン同期用の選出列が一致しなかった`);
  g1.destroy();
  g2.destroy();
});

test('開始直列＆15°回転＆コイントス前HUD非ネタバレ：完了後に先攻側のみ操作中＋15°回転可能', () => {
  const g = createTowerGame({ rosterPool: ROSTER_5 });
  // READY/GO中・コイントス中はどちらのHUDにも「操作中」を出さず先攻を伏せる！
  g.readyLocked = true;
  g.coinToss = null;
  assert(g.getActiveTurnOwnerForHud() === null, 'READY/GO中にHUDへ操作中が出てしまった！');
  g.unlockAfterGo();
  assert(Boolean(g.coinToss), 'READY解除後にコイントスが始まらなかった！');
  assert(g.getActiveTurnOwnerForHud() === null, 'コイントス中にHUDへ操作中が出てネタバレしてしまった！');
  // コイントス完了まで進める
  virtualNowMs = g.coinToss.startAt + g.coinToss.flipDur + g.coinToss.holdDur + (g.coinToss.postGapDur || 0) + 20;
  g.updateCoinToss(virtualNowMs);
  assert(!g.coinToss && !g.readyLocked, 'コイントス終了後もロックが解除されていない！');
  assert(g.getActiveTurnOwnerForHud() === g.turnOwner, 'コイントス終了後に先攻側がHUD操作中になっていない！');

  g.turnOwner = 'p1';
  g.updateTurnPrompt();
  assert(!g.canIControlNow(), 'ターンカットイン表示中に操作が通ってしまった！');
  // カットイン完全消滅後まで進める
  virtualNowMs = g.turnInputUnlockAt + 10;
  assert(g.canIControlNow(), 'ターンカットイン終了後も操作解禁されない！');
  const before = g.cursorAngle;
  g.rotateRight();
  const diffDeg = Math.round(((g.cursorAngle - before) * 180) / Math.PI);
  assert(diffDeg === 15, `回転角が15°ではない (${diffDeg}°)`);
  g.destroy();
});

test('全3台座（標準・極細・シーソー）：中央投下が変に跳ねず完全静止し、シーソー角も25°以内', () => {
  for (const st of ['standard', 'narrow', 'seesaw']) {
    const g = createTowerGame({ bridgeStage: st, rosterPool: ROSTER_5 });
    g.cursorX = 360;
    g.cursorAngle = 0;
    g.dropCurrentHuman();
    assert(g.waitingSettle, `[${st}] 投下後に waitingSettle にならなかった`);
    stepTowerFrames(g, 320);
    assert(!g.finished, `[${st}] 中央投下なのに落下敗北してしまった`);
    assert(!g.waitingSettle, `[${st}] 着地後に完全静止判定へ移行できなかった`);
    if (st === 'seesaw' && g.pedestalBody) {
      const deg = Math.abs((g.pedestalBody.getAngle() * 180) / Math.PI);
      assert(deg <= 26.5, `シーソー角度が上限25°を大きく超えた (${deg.toFixed(1)}°)`);
    }
    g.destroy();
  }
});

test('落下敗北判定：台座外へ投下すると即座にFINISH演出＆勝者判定が正しく発火する', () => {
  const g = createTowerGame({ bridgeStage: 'standard', rosterPool: ROSTER_5 });
  g.turnOwner = 'p1';
  g.cursorX = 650; // 台座の大きく外側
  g.dropCurrentHuman();
  stepTowerFrames(g, 260);
  assert(g.finished, '台座外へ落としたのに決着判定(finished)にならなかった');
  assert(Boolean(g.finishAnim), '決着時のFINISHアニメーションが生成されていない');
  assert(g.winnerLabel === 'p2', `1Pが落としたのに勝者が2Pではない (${g.winnerLabel})`);
  assert(g.towerSplashFx.length > 0, '落下時のGPUスプラッシュVFXが発火していない');
  g.destroy();
});

test('v15.0 全体カメラ固定＆高高度投下時のカメラブレゼロ保証', () => {
  // 1) 全体表示ONで投下しても overviewZoom・scale・cameraY がブレず完全固定されること
  const gOv = createTowerGame({ bridgeStage: 'standard', rosterPool: ROSTER_5 });
  gOv.toggleOverviewZoom();
  stepTowerFrames(gOv, 40);
  const scaleBefore = gOv.computeViewLayout().scale;
  const camBefore = gOv.cameraY;
  gOv.cursorX = 360;
  gOv.dropCurrentHuman();
  assert(gOv.overviewZoom === true, '投下直後に全体表示(overviewZoom)が解除された');
  stepTowerFrames(gOv, 18); // 落下中
  const scaleMidFall = gOv.computeViewLayout().scale;
  assert(Math.abs(scaleMidFall - scaleBefore) < 0.002, `全体表示で投下中にスケールがブレた (${scaleBefore.toFixed(4)} -> ${scaleMidFall.toFixed(4)})`);
  assert(Math.abs(gOv.cameraY - camBefore) < 0.5, `全体表示で投下中にcameraYがブレた (${camBefore.toFixed(1)} -> ${gOv.cameraY.toFixed(1)})`);
  gOv.destroy();

  // 2) 高高度（タワーが既に高い状態）で通常カメラ投下しても、落下中にカメラが上へ引っ張られて戻るブレが起きないこと
  const gHi = createTowerGame({ bridgeStage: 'standard', rosterPool: ROSTER_5 });
  // 疑似的に高高度に着地済みキャラが存在する状態を作る
  gHi.stackedHumans.push({ position: { x: 360, y: 120 }, bounds: { min: { y: 40 }, max: { y: 180 } } });
  for (let i = 0; i < 60; i++) {
    virtualNowMs += 16;
    gHi.updateTimerAndCamera(virtualNowMs);
  }
  const hiCamBefore = gHi.cameraY;
  gHi.cursorX = 360;
  gHi.dropCurrentHuman();
  let maxDrift = 0;
  for (let i = 0; i < 20; i++) {
    virtualNowMs += 16;
    gHi.updateTimerAndCamera(virtualNowMs);
    maxDrift = Math.max(maxDrift, Math.abs(gHi.cameraY - hiCamBefore));
  }
  assert(maxDrift < 2.5, `高高度投下中にカメラがブレた (maxDrift=${maxDrift.toFixed(2)}px)`);
  gHi.destroy();
});

test('PixiJS GPU VFX＆ポーズ時間シフト＆HUD安全余白計算が正しく機能する', () => {
  const g = createTowerGame({ bridgeStage: 'seesaw', rosterPool: ROSTER_5 });
  g.spawnWaterSplash(360, 648);
  assert(g.towerSplashFx.length === 1, '落下スプラッシュGPU VFXが生成されていない');
  g.spawnDustBurst(360, 560, '#fff6de', 8);
  g.spawnCelebrateBurst(360, 420, '#ffe047');
  assert(g.towerLandFx.length === 0 && g.towerCelebrateFx.length === 0, '無効化済みの着地／お祝いエフェクトが残っている');

  const bornBefore = g.towerSplashFx[0].born;
  g.setPaused(true);
  virtualNowMs += 1500;
  g.setPaused(false);
  assert(g.towerSplashFx[0].born === bornBefore + 1500, 'ポーズ解除時にGPU VFXのborn時刻が正しくシフトされていない');

  const view = g.computeViewLayout();
  assert(typeof view.toolsRightReservePx === 'number' && view.toolsRightReservePx >= 0, '右上ツール予約幅が算出されていない');
  assert(typeof g.getRenderCanvas === 'function' && g.getRenderCanvas() === g.canvas, 'Node環境でgetRenderCanvasが安全フォールバックしていない');
  g.destroy();
  assert(g.pixiHost === null, 'destroy後にpixiHostが解放されていない');
});

test('ソフトランディング反動軽減：着地直後の上跳ね・横弾きを抑えつつ端外れは自然に落下する', () => {
  const g = createTowerGame({ bridgeStage: 'standard', rosterPool: ROSTER_5 });
  // 1体目を中央へ着地させ、2体目を少し斜め(15°)に上へ重ねて着地直後の最大上跳ね速度を計測！
  g.cursorX = 360;
  g.cursorAngle = 0;
  g.dropCurrentHuman();
  stepTowerFrames(g, 240);
  assert(!g.finished && !g.waitingSettle, '1体目の安定着地に失敗');

  g.turnOwner = 'p1';
  g.turnInputUnlockAt = virtualNowMs - 10;
  g.cursorX = 368;
  g.cursorAngle = Math.PI / 12; // 15°傾けて着地反動を発生させる
  g.dropCurrentHuman();
  const dropped = g.stackedHumans[g.stackedHumans.length - 1];
  let maxUpwardVy = 0;
  let sawCushion = false;
  for (let f = 0; f < 220; f++) {
    virtualNowMs += 1000 / 60;
    for (let s = 0; s < 3; s++) {
      for (const h of g.stackedHumans) {
        const v = h.body.getLinearVelocity();
        if (v.y > 7.6) h.body.setLinearVelocity({ x: v.x, y: 7.6 });
      }
      if ((dropped.landingCushionSteps || 0) > 0) sawCushion = true;
      g.world.step((1 / 60) / 3, 12, 8);
      g.applyLandingCushionPostStep();
      if (dropped.landedOnce) {
        const vy = dropped.body.getLinearVelocity().y;
        if (vy < maxUpwardVy) maxUpwardVy = vy;
      }
    }
    g.syncBodiesToPixelState();
    g.checkCollapseOrNextTurn(virtualNowMs);
    if (g.finished || !g.waitingSettle) break;
  }
  assert(sawCushion, '着地ソフトクッション(landingCushionSteps)が発動しなかった');
  assert(!g.finished, `15°重ね着地で反動により落ちてしまった (maxUpwardVy=${maxUpwardVy.toFixed(2)})`);
  assert(maxUpwardVy > -1.2, `着地後の上跳ね反動が大きすぎる (maxUpwardVy=${maxUpwardVy.toFixed(2)})`);
  g.destroy();
});

test('CPU難易度3段階（weak / normal / strong）：設定保持と配置ブレ・重心補正・風補正の差別化', () => {
  const gw = createTowerGame({ cpuDifficulty: 'weak' });
  const gn = createTowerGame({ cpuDifficulty: 'normal' });
  const gs = createTowerGame({ cpuDifficulty: 'strong' });
  const pw = gw.getCpuProfile();
  const pn = gn.getCpuProfile();
  const ps = gs.getCpuProfile();
  assert(gw.cpuDifficulty === 'weak' && gn.cpuDifficulty === 'normal' && gs.cpuDifficulty === 'strong', 'cpuDifficulty保持失敗');
  assert(pw.jitterMult > pn.jitterMult && pn.jitterMult > ps.jitterMult, '配置ブレが weak > normal > strong になっていない');
  assert(ps.centerBias > pn.centerBias && pn.centerBias > pw.centerBias, '重心補正が strong > normal > weak になっていない');
  assert(ps.windComp > pn.windComp && pn.windComp > pw.windComp, '風補正が strong > normal > weak になっていない');
  gw.destroy(); gn.destroy(); gs.destroy();
});

console.log(`\n結果: ${passed} PASS / ${failed} FAIL`);
if (failed > 0) process.exit(1);
