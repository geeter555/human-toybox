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
  const xBefore = g.lanes.p1.x;
  g.adjustLane('p1', 30, 0.3);
  const blockedWhilePaused = g.lanes.p1.x === xBefore;
  virtualNowMs += 3000;
  g.setPaused(false);
  g.adjustLane('p1', 20, 0.2);
  const movedAfterResume = g.lanes.p1.x !== xBefore;

  // 2) ローカル2P同時マルチタッチ：左半分=1P・右半分=2Pが互いに操作を乗っ取らない
  g.render(virtualNowMs);
  g.onDown({
    cancelable: true,
    preventDefault() {},
    touches: [{ identifier: 1, clientX: 80, clientY: 420 }, { identifier: 2, clientX: 280, clientY: 420 }],
    changedTouches: [{ identifier: 1, clientX: 80, clientY: 420 }, { identifier: 2, clientX: 280, clientY: 420 }]
  });
  const lockOk = g.activeDrags.get(1)?.targetKey === 'p1' && g.activeDrags.get(2)?.targetKey === 'p2';
  // 1Pの指を画面右半分までドラッグしてもp1のみ動く（2Pを乗っ取らない！）
  const p2Before = g.lanes.p2.x;
  g.onMove({
    cancelable: true,
    preventDefault() {},
    touches: [{ identifier: 1, clientX: 300, clientY: 420 }],
    changedTouches: [{ identifier: 1, clientX: 300, clientY: 420 }]
  });
  const noHijack = g.lanes.p2.x === p2Before;
  g.onUp({ changedTouches: [{ identifier: 1 }, { identifier: 2 }] });

  // 2.5) 3D迫り壁フィット判定（低空ジャンプバー＋実写シルエット壁＆双方向45°スナップ回転）
  const lowBarWall = { type: 'low_bar', barH: 64, z: 0.01 };
  g.lanes.p1.x = 0; g.lanes.p1.angle = 0; g.lanes.p1.jumpY = 0;
  const groundHitsBar = g.evaluateFighterFitsWall(f1, g.lanes.p1, lowBarWall) === false;
  g.lanes.p1.jumpY = 82; // 低めジャンプ到達高度(約86px)以内でクリアできること！
  const jumpClearsBar = g.evaluateFighterFitsWall(f1, g.lanes.p1, lowBarWall) === true;

  const silWall = {
    type: 'photo_silhouette',
    holeX: 30,
    holeCenterH: 58,
    tiltRad: -Math.PI / 4, // -45°
    fitToleranceX: 44,
    fitToleranceH: 44,
    fitToleranceAng: 0.48,
    z: 0.01
  };
  g.lanes.p1.x = 30; g.lanes.p1.jumpY = 0; g.lanes.p1.angle = Math.PI / 4; // +45° → 90°ズレで不一致
  const silRejectWrongAng = g.evaluateFighterFitsWall(f1, g.lanes.p1, silWall) === false;
  g.lanes.p1.angle = 0;
  g.rotateLeft('p1'); // 1タップで厳密 -45° スナップ！
  const rotLeftExact = Math.abs(g.lanes.p1.angle - (-Math.PI / 4)) < 1e-6;
  const silSnapFits = g.evaluateFighterFitsWall(f1, g.lanes.p1, silWall) === true;
  g.rotateRight('p1'); // 1タップで厳密 0° に戻る！
  const rotRightExact = Math.abs(g.lanes.p1.angle) < 1e-6;
  const wall3dFitOk = groundHitsBar && jumpClearsBar && silRejectWrongAng && rotLeftExact && silSnapFits && rotRightExact;

  // 2.8) 2枚目の壁は必ず目玉の「実写シルエット壁」＆無限耐久30ウェーブ連続スポーンで
  //      天空アーチが一切出ず、全傾き角度が厳密45°刻み（人型シルエットは360°全8方向）であること！
  g.wallIndex = 1;
  g.spawnNextWall();
  const secondIsPhotoSilhouette = g.currentWall?.type === 'photo_silhouette';
  let noSkyArch = true;
  let allAngles45Deg = true;
  const deg45 = Math.PI / 4;
  for (let i = 0; i < 30; i++) {
    g.spawnNextWall();
    const w = g.currentWall;
    if (w.type === 'sky_arch') noSkyArch = false;
    if (w.type === 'photo_silhouette' || w.type === 'tilted_slot') {
      const rem = Math.abs((w.tiltRad / deg45) - Math.round(w.tiltRad / deg45));
      if (rem > 1e-5) allAngles45Deg = false;
    }
  }

  // 2.9) v13.2 2連ハードル＆サメの背ビレ＆サドンデス延長戦（同時ミス⇒演出⇒仕切り直しREADY/GO）検証
  const dblWall = { type: 'double_hurdle', barH: 58, z: 0.01, hurdleGapZ: 0.42 };
  const sharkWall = { type: 'shark_fin', barH: 56, sharkMode: 'sweep', sharkDir: 1, z: 0.01 };
  g.lanes.p1.x = 0; g.lanes.p1.angle = 0; g.lanes.p1.jumpY = 0;
  const sharkHitsGround = g.evaluateFighterFitsWall(f1, g.lanes.p1, sharkWall) === false;
  const dblHitsGround = g.evaluateFighterFitsWall(f1, g.lanes.p1, dblWall) === false;
  g.lanes.p1.jumpY = 78;
  const sharkJumpClears = g.evaluateFighterFitsWall(f1, g.lanes.p1, sharkWall) === true;
  const dblJumpClears = g.evaluateFighterFitsWall(f1, g.lanes.p1, dblWall) === true;

  // サドンデス延長シーケンス（同時3ミス → 演出ロック → ♡1復活＆整列 → READY → GOで操作解禁！）
  g.lanes.p1.hearts = 0;
  g.lanes.p2.hearts = 0;
  g.startSuddenDeathExtension(virtualNowMs);
  const sdLockedAtStart = g.readyLocked === true && Boolean(g.suddenDeathSeq);
  virtualNowMs += 500;
  g.updateSuddenDeathExtension(virtualNowMs);
  const sdRevivedBoth = g.lanes.p1.hearts === 1 && g.lanes.p2.hearts === 1 && g.readyLocked === true;
  virtualNowMs += 1500; // el=2000ms (READY中：まだロック)
  g.updateSuddenDeathExtension(virtualNowMs);
  const sdLockedInReady = g.readyLocked === true;
  virtualNowMs += 800; // el=2800ms (GO!!：操作解禁＆次壁スポーン!)
  g.updateSuddenDeathExtension(virtualNowMs);
  const sdUnlockedOnGo = g.readyLocked === false && Boolean(g.currentWall);
  virtualNowMs += 700; // el=3500ms (シーケンス完全終了)
  g.updateSuddenDeathExtension(virtualNowMs);
  const sdDoneClean = g.suddenDeathSeq === null;
  const v132ExtrasOk = sharkHitsGround && dblHitsGround && sharkJumpClears && dblJumpClears &&
    sdLockedAtStart && sdRevivedBoth && sdLockedInReady && sdUnlockedOnGo && sdDoneClean;

  // 3) 無限耐久の勝敗判定（3回ミスで即敗北・残ハート優先・同数なら突破数）
  g.lanes.p1.passed = 9;
  g.lanes.p2.passed = 7;
  g.lanes.p1.hearts = 0;
  g.lanes.p2.hearts = 2;
  const summary = g.getMatchResultSummary();
  g.finishMatch();
  const heartTieBreakOk = summary.p1Won === false && finishedRes?.win === false;

  // 4) 狭幅320px＆PC1280px描画（新2連ハードル・サメの背ビレ含む全7壁タイプ）で例外ゼロ
  let renderOk = true;
  const testTypes = ['photo_silhouette', 'tall_slot', 'low_bar', 'double_hurdle', 'shark_fin', 'corner_gap', 'tilted_slot'];
  for (const t of testTypes) {
    g.currentWall.type = t;
    g.currentWall.hurdleGapZ = 0.42;
    for (const [w, h] of [[320, 568], [390, 844], [1280, 840]]) {
      cv.width = w; cv.height = h; cv.clientWidth = w; cv.clientHeight = h;
      cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: w, height: h });
      try { g.render(virtualNowMs); } catch (_) { renderOk = false; }
    }
  }
  g.destroy();

  check(
    'GAME 04 3Dカベ穴：無限耐久＋双方向45°回転＋2連ハードル＆サメ背ビレ＋サドンデス延長READY/GO＋全7壁描画OK',
    blockedWhilePaused && movedAfterResume && lockOk && noHijack && wall3dFitOk && secondIsPhotoSilhouette && noSkyArch && allAngles45Deg && v132ExtrasOk && heartTieBreakOk && renderOk,
    `pause=${blockedWhilePaused}/${movedAfterResume}, lock=${lockOk}, noHijack=${noHijack}, wall3d=${wall3dFitOk}, sil2nd=${secondIsPhotoSilhouette}, noSkyArch=${noSkyArch}, ang45=${allAngles45Deg}, v132=${v132ExtrasOk}, tieBreak=${heartTieBreakOk}, render=${renderOk}`
  );

  // 5) v14.0 案Bトイブロックトンネル奥スタート＋3色ランダム壁＆ハードル＋5回成功ごと一定間隔スピードアップ＋サメ左右往復＋JUMPのみガイド
  const g14 = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: false, wallholeSpeed: 'normal', matchSeed: 202614 }
  );
  g14.unlockAfterGo();
  const spawnedFarInTunnel = g14.currentWall && g14.currentWall.z >= 1.55;
  const colorSet = new Set();
  let only3Colors = true;
  let allSharksPatrol = true;
  for (let i = 0; i < 40; i++) {
    g14.spawnNextWall();
    const w = g14.currentWall;
    colorSet.add(w.palette?.id);
    if (!['red', 'yellow', 'blue'].includes(w.palette?.id)) only3Colors = false;
    if (w.type === 'shark_fin' && w.sharkMode !== 'patrol') allSharksPatrol = false;
  }
  const all3ColorsSeen = colorSet.has('red') && colorSet.has('yellow') && colorSet.has('blue');
  // 5回成功ごとの一定間隔スピードアップ検証（旧爆速水準0.00795スタート・0回/4回は同速・5回で+1段・10回でさらに同一増分で+2段！）
  g14.lanes.p1.passed = 0; g14.lanes.p2.passed = 0; g14.speedLevel = 0;
  g14.spawnNextWall(); const spd0 = g14.currentWall.speedZ;
  g14.lanes.p1.passed = 4; g14.spawnNextWall(); const spd4 = g14.currentWall.speedZ;
  g14.lanes.p1.passed = 5; g14.spawnNextWall(); const spd5 = g14.currentWall.speedZ;
  g14.lanes.p1.passed = 10; g14.spawnNextWall(); const spd10 = g14.currentWall.speedZ;
  const d1 = spd5 - spd0;
  const d2 = spd10 - spd5;
  const stepSpeedOk =
    spd0 >= 0.0078 &&
    Math.abs(spd4 - spd0) < 1e-6 &&
    d1 > 0.0012 &&
    Math.abs(d2 - d1) < 1e-6 &&
    g14.speedLevel === 2;

  // v14.1/v14.7 誤操作防止タップジャンプ設計検証：
  //   (1) 上スワイプ/横ドラッグでは絶対誤ジャンプしない
  //   (2) 右に20px動かして元の位置に戻して離しても絶対誤ジャンプしない
  //   (3) 300ms長押しして離しても誤ジャンプしない
  //   (4) HUD領域タップでは誤ジャンプしない
  //   (5) クリーンな短時間タップ(移動<=10px, 80ms)でのみジャンプ発動＆専用エフェクト(tapJumpFx)生成＆横ズレゼロ！
  g14.lanes.p1.jumpY = 0; g14.lanes.p1.jumpVy = 0;
  g14.render(virtualNowMs);
  // (1) 上スワイプ
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 500 });
  virtualNowMs += 70;
  g14.onMove({ cancelable: true, preventDefault() {}, clientX: 240, clientY: 380 });
  g14.onUp({});
  const noSwipeJump = g14.lanes.p1.jumpY === 0 && g14.lanes.p1.jumpVy === 0;
  // (2) 20pxドラッグ→元位置に戻して離す
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 500 });
  virtualNowMs += 50;
  g14.onMove({ cancelable: true, preventDefault() {}, clientX: 222, clientY: 500 });
  virtualNowMs += 40;
  g14.onMove({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 500 });
  g14.onUp({});
  const noReturnDragJump = g14.lanes.p1.jumpY === 0 && g14.lanes.p1.jumpVy === 0;
  // (3) 300ms長押しホールドして離す
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 500 });
  virtualNowMs += 300;
  g14.onUp({});
  const noHoldJump = g14.lanes.p1.jumpY === 0 && g14.lanes.p1.jumpVy === 0;
  // (4) 上部HUD領域タップ
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 30 });
  virtualNowMs += 60;
  g14.onUp({});
  const noHudTapJump = g14.lanes.p1.jumpY === 0 && g14.lanes.p1.jumpVy === 0;
  // (5) クリーンタップ(4px微ブレ, 80ms) → 横ズレゼロでジャンプ発動＆tapJumpFx生成！
  const xBeforeTap = g14.lanes.p1.x;
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 220, clientY: 460 });
  virtualNowMs += 40;
  g14.onMove({ cancelable: true, preventDefault() {}, clientX: 224, clientY: 462 });
  virtualNowMs += 40;
  g14.onUp({});
  const cleanTapJumped = g14.lanes.p1.jumpVy > 0 && g14.lanes.p1.x === xBeforeTap && g14.tapJumpFx.length === 1;
  g14.render(virtualNowMs + 60);
  g14.destroy();

  check(
    'v14.0/v14.7 GAME 04 案B刷新＋誤爆ゼロ画面タップジャンプ＆専用エフェクト＋45°刻み',
    spawnedFarInTunnel && only3Colors && all3ColorsSeen && allSharksPatrol && stepSpeedOk && noSwipeJump && noReturnDragJump && noHoldJump && noHudTapJump && cleanTapJumped,
    `z=${spawnedFarInTunnel}, colors=${Array.from(colorSet).join('/')}, patrol=${allSharksPatrol}, spds=[${spd0.toFixed(5)},${spd4.toFixed(5)},${spd5.toFixed(5)},${spd10.toFixed(5)}], tapGuard=[${noSwipeJump},${noReturnDragJump},${noHoldJump},${noHudTapJump},${cleanTapJumped}]`
  );

  // 6) v14.2 新ルール（出題コース: silhouette / action ＆ ライフ数: ♡1 / ♡5）＋ツイン並列シルエット壁（白枠固定＆自キャラ穴判定）
  const gSil = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: true, wallholeCourse: 'silhouette', wallholeLives: 5, matchSeed: 2026142 }
  );
  const lives5InitOk = gSil.maxHearts === 5 && gSil.lanes.p1.hearts === 5 && gSil.lanes.p2.hearts === 5;
  let allSilhouette = true;
  let twinSepOk = true;
  let sawLeftP1 = false;
  let sawRightP1 = false;
  for (let i = 0; i < 16; i++) {
    const w = gSil.currentWall;
    if (w.type !== 'photo_silhouette') allSilhouette = false;
    if (!Array.isArray(w.twinHoles) || w.twinHoles.length !== 2) {
      twinSepOk = false;
    } else {
      const dist = Math.abs(w.twinHoles[0].holeX - w.twinHoles[1].holeX);
      if (dist < 180) twinSepOk = false;
      const p1Sl = w.twinHoles.find((s) => s.owner === 'p1');
      if (p1Sl) {
        if (p1Sl.holeX < 0) sawLeftP1 = true;
        else sawRightP1 = true;
      }
    }
    gSil.spawnNextWall();
  }
  // 異なるキャラ対戦時：1Pは1P穴のみ通過OK（2P穴ではNG）、2Pは2P穴のみ通過OK（1P穴ではNG）！
  const tw = gSil.currentWall;
  const p1Slot = tw.twinHoles.find((s) => s.owner === 'p1');
  const p2Slot = tw.twinHoles.find((s) => s.owner === 'p2');
  const testJumpY = tw.isJumpSilhouette ? 76 : 0;
  gSil.lanes.p1.x = p1Slot.holeX; gSil.lanes.p1.angle = p1Slot.tiltRad; gSil.lanes.p1.jumpY = testJumpY;
  const p1FitsOwn = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, tw) === true;
  gSil.lanes.p1.x = p2Slot.holeX; gSil.lanes.p1.angle = p2Slot.tiltRad;
  const p1RejectsOpp = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, tw) === false;
  gSil.lanes.p2.x = p2Slot.holeX; gSil.lanes.p2.angle = p2Slot.tiltRad; gSil.lanes.p2.jumpY = testJumpY;
  const p2FitsOwn = gSil.evaluateFighterFitsWall(f2, gSil.lanes.p2, tw) === true;
  gSil.lanes.p2.x = p1Slot.holeX; gSil.lanes.p2.angle = p1Slot.tiltRad;
  const p2RejectsOpp = gSil.evaluateFighterFitsWall(f2, gSil.lanes.p2, tw) === false;

  // v14.3 360°ランダム回転（±60°超の角度が出現）＋天井無しジャンプシルエット（地上NG・遅れジャンプjumpY=36 OK・高跳びjumpY=120 OK！）＋高密度spawnZ検証
  let sawWide360Angle = false;
  let sawJumpSil = false;
  let sawGroundSil = false;
  const denseSilSpawnOk = gSil.currentWall.z < 1.50;
  for (let i = 0; i < 36; i++) {
    gSil.spawnNextWall();
    const w = gSil.currentWall;
    if (w.isJumpSilhouette) sawJumpSil = true;
    else sawGroundSil = true;
    for (const sl of w.twinHoles || []) {
      if (Math.abs(sl.tiltRad) > Math.PI / 3 + 0.05) sawWide360Angle = true;
    }
  }
  const openTopJumpWall = {
    type: 'photo_silhouette',
    isJumpSilhouette: true,
    holeCenterH: 128,
    fitToleranceX: 54,
    fitToleranceH: 52,
    fitToleranceAng: 0.50,
    twinHoles: [
      { owner: 'p1', fighter: f1, holeX: -115, holeCenterH: 128, tiltRad: Math.PI }, // 180°逆さま！
      { owner: 'p2', fighter: f2, holeX: 115, holeCenterH: 128, tiltRad: Math.PI / 2 }
    ]
  };
  gSil.lanes.p1.x = -115; gSil.lanes.p1.angle = -Math.PI; // -180° === +180°
  gSil.lanes.p1.jumpY = 0;
  const openTopRejectsGround = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, openTopJumpWall) === false;
  gSil.lanes.p1.jumpY = 36; // 多少遅れたジャンプでも通過OK！
  const openTopLateJumpOk = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, openTopJumpWall) === true;
  gSil.lanes.p1.jumpY = 86; // 頂点付近通過OK！
  const openTopApexOk = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, openTopJumpWall) === true;
  // v14.5/v14.6 地上四角穴(holeTop=132)＆天井四角穴(jump_slot: 74..206 同サイズ132)＆斜め長方形穴（歪みゼロ）検証！
  const rectSlotWall = { type: 'tall_slot', holeX: 0, holeW: 150, holeTop: 132, z: 0.01 };
  gSil.lanes.p1.x = 0; gSil.lanes.p1.angle = 0; gSil.lanes.p1.jumpY = 0;
  const openTopRectOk = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, rectSlotWall) === true;

  const jumpRectWall = { type: 'jump_slot', holeX: 0, holeW: 150, holeBottom: 74, holeTop: 206, z: 0.01 };
  gSil.lanes.p1.x = 0; gSil.lanes.p1.angle = 0; gSil.lanes.p1.jumpY = 0;
  const jumpRectRejectsGround = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, jumpRectWall) === false;
  gSil.lanes.p1.jumpY = 82;
  const jumpRectClearsAir = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, jumpRectWall) === true;

  // v15.0 ミックス完全ランダム連続生成（Lv.3で2〜3連複合＆クリア不可の壁→壁直結0件＆jump_slot/tilted_slot歪みゼロ！）
  const gMixEsc = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: false, wallholeCourse: 'mix', wallholeLives: 3, matchSeed: 2026150 }
  );
  gMixEsc.lanes.p1.passed = 15; // Lv.3 突入！
  let sawMixWallAction = false;
  let sawMix3Combo = false;
  let sawJumpSlot = false;
  let noBackToBackWalls = true;
  let tiltedRectClean = true;
  let mixEscRenderOk = true;
  const checkTiltedGate = (tw) => {
    const hw = tw.holeW * 0.5;
    const hh = tw.holeH * 0.5;
    const c = Math.cos(tw.tiltRad);
    const s = Math.sin(tw.tiltRad);
    const tLh = tw.holeCenterH + hw * s + hh * c;
    const tRh = tw.holeCenterH - hw * s + hh * c;
    const lhFL = (-hw * s - tw.holeCenterH) / c;
    const lhFR = (hw * s - tw.holeCenterH) / c;
    const fLx = tw.holeX - hw * c + lhFL * s;
    const fRx = tw.holeX + hw * c + lhFR * s;
    if (tLh < 4 || tLh > 268 || tRh < 4 || tRh > 268 || fLx < -256 || fRx > 256 || fLx >= fRx) return false;
    gMixEsc.lanes.p1.x = tw.holeX;
    gMixEsc.lanes.p1.angle = tw.tiltRad;
    gMixEsc.lanes.p1.jumpY = 0;
    if (!gMixEsc.evaluateFighterFitsWall(f1, gMixEsc.lanes.p1, tw)) return false;
    if (!gMixEsc.isPointInsideCutout((fLx + fRx) * 0.5, 2, tw, 0)) return false;
    return true;
  };
  for (let i = 0; i < 60; i++) {
    gMixEsc.spawnNextWall();
    const w = gMixEsc.currentWall;
    if (w.type === 'wall_action_combo' && Array.isArray(w.seqItems)) {
      if (w.seqItems.some((it) => it.kind === 'wall')) sawMixWallAction = true;
      if (w.seqItems.length >= 3) sawMix3Combo = true;
      for (let j = 1; j < w.seqItems.length; j++) {
        if (w.seqItems[j - 1].kind === 'wall' && w.seqItems[j].kind === 'wall') noBackToBackWalls = false;
      }
      for (const it of w.seqItems) {
        if (it.kind === 'wall' && it.wallSpec) {
          if (it.wallSpec.type === 'jump_slot') {
            sawJumpSlot = true;
            if ((it.wallSpec.holeTop - it.wallSpec.holeBottom) !== 132) tiltedRectClean = false;
          }
          if (it.wallSpec.type === 'tilted_slot' && !checkTiltedGate(it.wallSpec)) tiltedRectClean = false;
        }
      }
    }
    if (w.type === 'jump_slot') {
      sawJumpSlot = true;
      if ((w.holeTop - w.holeBottom) !== 132) tiltedRectClean = false;
    }
    if (w.type === 'tilted_slot' && !checkTiltedGate(w)) tiltedRectClean = false;
    try { gMixEsc.render(virtualNowMs + i * 40); } catch (_) { mixEscRenderOk = false; }
  }
  gMixEsc.destroy();
  const mixEscOk = sawMixWallAction && sawMix3Combo && noBackToBackWalls && sawJumpSlot && tiltedRectClean && jumpRectRejectsGround && jumpRectClearsAir && mixEscRenderOk;

  // 狭幅320pxでも♡5HUDが例外なく描画できること
  let lives5RenderOk = true;
  for (const [rw, rh] of [[320, 568], [390, 844], [720, 720]]) {
    const rcv = makeStubCanvas(rw, rh);
    gSil.canvas = rcv; gSil.ctx = rcv.getContext('2d');
    try { gSil.render(virtualNowMs); } catch (_) { lives5RenderOk = false; }
  }
  gSil.destroy();

  // 同キャラ対戦時：どちらの白枠穴にもフィット通過できること
  const gMirror = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f1,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: true, wallholeCourse: 'silhouette', wallholeLives: 1, matchSeed: 2026143 }
  );
  const lives1InitOk = gMirror.maxHearts === 1 && gMirror.lanes.p1.hearts === 1 && gMirror.lanes.p2.hearts === 1;
  const mw = gMirror.currentWall;
  const mJumpY = mw.isJumpSilhouette ? 76 : 0;
  gMirror.lanes.p1.x = mw.twinHoles[0].holeX; gMirror.lanes.p1.angle = mw.twinHoles[0].tiltRad; gMirror.lanes.p1.jumpY = mJumpY;
  const mirrorFit0 = gMirror.evaluateFighterFitsWall(f1, gMirror.lanes.p1, mw) === true;
  gMirror.lanes.p1.x = mw.twinHoles[1].holeX; gMirror.lanes.p1.angle = mw.twinHoles[1].tiltRad; gMirror.lanes.p1.jumpY = mJumpY;
  const mirrorFit1 = gMirror.evaluateFighterFitsWall(f1, gMirror.lanes.p1, mw) === true;
  gMirror.destroy();

  // actionコース：高密度（3連ハードル＆サメ×ハードル複合コンボ含む）＋全描画例外ゼロ検証
  const gAct = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: false, wallholeCourse: 'action', wallholeLives: 3, matchSeed: 2026144 }
  );
  const denseActSpawnOk = gAct.currentWall.z < 1.52;
  let allActionOnly = true;
  let sawTripleHurdle = false;
  let sawSharkHurdleCombo = false;
  let actRenderOk = true;
  const actTypes = new Set();
  for (let i = 0; i < 30; i++) {
    const w = gAct.currentWall;
    actTypes.add(w.type);
    if (!['low_bar', 'double_hurdle', 'triple_hurdle', 'shark_hurdle_combo', 'shark_fin'].includes(w.type)) allActionOnly = false;
    if (w.type === 'triple_hurdle' && w.seqItems?.length === 3) sawTripleHurdle = true;
    if (w.type === 'shark_hurdle_combo' && w.seqItems?.some((it) => it.kind === 'shark') && w.seqItems?.some((it) => it.kind === 'hurdle')) sawSharkHurdleCombo = true;
    try { gAct.render(virtualNowMs + i * 50); } catch (_) { actRenderOk = false; }
    gAct.spawnNextWall();
  }
  gAct.destroy();

  check(
    'v14.2/v14.5 GAME 04 新ルール＆ツイン白枠360°＆キャラ身長四角穴＆ミックス段階複合コンボ',
    lives5InitOk && lives1InitOk && allSilhouette && twinSepOk && sawLeftP1 && sawRightP1 &&
      p1FitsOwn && p1RejectsOpp && p2FitsOwn && p2RejectsOpp && mirrorFit0 && mirrorFit1 &&
      sawWide360Angle && sawJumpSil && sawGroundSil && denseSilSpawnOk &&
      openTopRejectsGround && openTopLateJumpOk && openTopApexOk && openTopRectOk && mixEscOk &&
      allActionOnly && denseActSpawnOk && sawTripleHurdle && sawSharkHurdleCombo && actRenderOk && lives5RenderOk,
    `l5=${lives5InitOk}, l1=${lives1InitOk}, sil=${allSilhouette}, sep=${twinSepOk}, 360=${sawWide360Angle}, jumpSil=${sawJumpSil}/${sawGroundSil}, jumpFit=${openTopRejectsGround}/${openTopLateJumpOk}/${openTopApexOk}/${openTopRectOk}, mixEsc=${mixEscOk}, act=${allActionOnly}(triple=${sawTripleHurdle},combo=${sawSharkHurdleCombo},dense=${denseActSpawnOk},render=${actRenderOk})`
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
  // ラウンド1お題全面ポップ中は先押しタップをブロックし、ポップ終了後に即得点可能！
  g2p.render(virtualNowMs);
  const v = g2p.lastView;
  const clientX = v.originX + g2p.realEntityP2.x * v.scale;
  const clientY = v.originY + g2p.realEntityP2.y * v.scale;
  g2p.onDown({ clientX, clientY });
  const blockedDuringIntro = g2p.p2Wins === 0;
  virtualNowMs += 2600;
  g2p.render(virtualNowMs);
  g2p.onDown({ clientX, clientY });
  const p2Scored = blockedDuringIntro && g2p.p2Wins === 1 && g2p.p1Wins === 0;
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

{
  // 5) v13.7 GAME 04 & GAME 05 CPU難易度3段階（weak / normal / strong）差別化検証
  const cv = makeStubCanvas(720, 620);
  const f1 = makeF('fa', 'キャラA');
  const f2 = makeF('fb', 'キャラB');
  const whW = new WallHoleGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'weak' });
  const whN = new WallHoleGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'normal' });
  const whS = new WallHoleGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'strong' });
  const pwhW = whW.getCpuDifficultyProfile();
  const pwhN = whN.getCpuDifficultyProfile();
  const pwhS = whS.getCpuDifficultyProfile();
  const whDiffOk =
    whW.cpuDifficulty === 'weak' && whN.cpuDifficulty === 'normal' && whS.cpuDifficulty === 'strong' &&
    pwhW.baseMiss > pwhN.baseMiss && pwhN.baseMiss > pwhS.baseMiss &&
    pwhS.moveLerp > pwhN.moveLerp && pwhN.moveLerp > pwhW.moveLerp;
  whW.destroy(); whN.destroy(); whS.destroy();

  const fcW = new FindCloneGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'weak' });
  const fcN = new FindCloneGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'normal' });
  const fcS = new FindCloneGame(cv, f1, f2, { onTurn() {}, onFinish() {} }, { cpuDifficulty: 'strong' });
  const rW = fcW.getCpuSearchRangeMs();
  const rN = fcN.getCpuSearchRangeMs();
  const rS = fcS.getCpuSearchRangeMs();
  const fcDiffOk =
    fcW.cpuDifficulty === 'weak' && fcN.cpuDifficulty === 'normal' && fcS.cpuDifficulty === 'strong' &&
    rW.min > rN.min && rN.min > rS.min;
  fcW.destroy(); fcN.destroy(); fcS.destroy();

  check(
    'v13.7 GAME 04 & 05 CPU難易度3段階（weak / normal / strong）：ミス率・追従速度・発見スピードの差別化',
    whDiffOk && fcDiffOk,
    `whOk=${whDiffOk}, fcOk=${fcDiffOk}, fcMin=[${rW.min},${rN.min},${rS.min}]`
  );
}

// Test 7: nightly/2026-12-29 GAME 04 右クリック誤爆ジャンプ防止＆狭幅320px/横画面 頭上名前ラベル重なりゼロ
{
  const cv = makeStubCanvas(320, 640);
  const g = new WallHoleGame(cv, makeF('f1', 'P1'), makeF('f2', 'P2'), { onTurn() {}, onFinish() {} }, { matchSeed: 991 });
  g.readyLocked = false;
  g.lastView = { cssW: 320, cssH: 640, isCompact: true, hudSafeBottomPx: 112 };
  // 右クリック（button=2）の mousedown -> mouseup でジャンプが誤爆しないこと
  const jumpBefore = g.lanes.p1.jumpVy;
  g.onDown({ button: 2, clientX: 160, clientY: 420, cancelable: true, preventDefault() {} });
  g.onUp({ button: 2, clientX: 160, clientY: 420 });
  const noRightClickJump = g.lanes.p1.jumpVy === jumpBefore && g.tapJumpFx.length === 0;
  // 狭幅320pxで初期近接状態の「プレイヤー1」と「CPU」が水平または垂直に完全に分離されること
  const measure = (t) => String(t).length * 10.5;
  const p1L = g.computeFighterLabelLayout(g.lastView, 'p1', 120, 320, 'プレイヤー1', 200, 'CPU', measure);
  const p2L = g.computeFighterLabelLayout(g.lastView, 'p2', 200, 320, 'CPU', 120, 'プレイヤー1', measure);
  const w1 = measure('プレイヤー1'), w2 = measure('CPU');
  const hOverlap = (p1L.x + w1 * 0.5) > (p2L.x - w2 * 0.5) && (p2L.x + w2 * 0.5) > (p1L.x - w1 * 0.5);
  const vOverlap = Math.abs(p1L.y - p2L.y) < 12;
  const labelSeparated = !(hOverlap && vOverlap);
  g.destroy();

  check(
    'nightly/2026-12-29 GAME 04 PC右クリック回転時のジャンプ誤爆ゼロ＆狭幅頭上ラベル重なりゼロ',
    noRightClickJump && labelSeparated,
    `noRightClickJump=${noRightClickJump}, p1L=(${p1L.x.toFixed(1)},${p1L.y.toFixed(1)}), p2L=(${p2L.x.toFixed(1)},${p2L.y.toFixed(1)})`
  );
}

// Test 8: GAME 04 着地直前120msジャンプ先行入力バッファ＆ポーズ時間シフト（本番startループ駆動）
{
  const origRaf = globalThis.requestAnimationFrame;
  let capturedStep = null;
  globalThis.requestAnimationFrame = (fn) => { capturedStep = fn; return 1; };
  const cv = makeStubCanvas(390, 844);
  const g = new WallHoleGame(cv, makeF('f1', 'P1'), makeF('f2', 'P2'), { onTurn() {}, onFinish() {} }, { matchSeed: 992 });
  g.readyLocked = false;
  g.lanes.p1.jumpY = 10;
  g.lanes.p1.jumpVy = -14;
  // 着地直前の空中タップ → 先行予約され即ジャンプはfalse
  const immediate = g.jump('p1', { x: 195, y: 500 });
  const bufferedAt = g.lanes.p1.jumpBufferUntil;
  // ポーズを挟んでも予約期限がシフトされること
  g.setPaused(true);
  virtualNowMs += 500;
  g.setPaused(false);
  const shiftedOk = g.lanes.p1.jumpBufferUntil >= bufferedAt + 480;
  // 本番 start() の requestAnimationFrame step を1フレーム進めると自動で再ジャンプ発火すること
  g.start();
  virtualNowMs += 17;
  if (capturedStep) capturedStep();
  const autoJumped = g.lanes.p1.jumpVy > 0 && g.lanes.p1.jumpBufferUntil === 0;
  g.running = false;
  g.destroy();
  globalThis.requestAnimationFrame = origRaf;

  check(
    'GAME 04 先行入力バッファ(120ms)：着地直前入力の予約・ポーズシフト・着地即再ジャンプ発火',
    !immediate && shiftedOk && autoJumped,
    `immediate=${immediate}, shiftedOk=${shiftedOk}, autoJumped=${autoJumped}`
  );
}

// Test 9: v15.1/v15.2 GAME 05 PixiJS v8 案B×案A刷新＋お題全面ポップ＋縦拡充＋フリーズ残り秒数
{
  const cv = makeStubCanvas(1280, 860);
  const f1 = makeF('fa', 'キャラA');
  const f2 = makeF('fb', 'キャラB');
  const g = new FindCloneGame(
    cv,
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: false, findcloneTargetWins: 5, matchSeed: 202605 }
  );
  g.running = true;
  g.unlockAfterGo();
  const introStartedOnR1 = g.isRoundIntroActive(virtualNowMs) && g.roundIntro?.roundNum === 1 && g.roundIntro?.dur === 2500;
  g.render(virtualNowMs + 200);
  // 2.5秒ポップの途中（+1500ms）ではまだロック中、終了後（+2600ms）に判定有効！
  const stillActiveAt1500 = g.isRoundIntroActive(virtualNowMs + 1500);
  virtualNowMs += 2600;
  g.render(virtualNowMs);
  const v = g.lastView;

  // 右クリック（button=2）では本物・ニセモノとも反応しないこと（K-17）
  const rx = v.originX + g.realEntity.x * v.scale;
  const ry = v.originY + g.realEntity.y * v.scale;
  g.onDown({ button: 2, clientX: rx, clientY: ry });
  const noRightClickTrigger = g.p1Wins === 0 && !g.inRoundReveal;

  // お手つきタップで厳密1.0秒フリーズ発動＆残り秒数描画で例外ゼロ
  const fake = g.crowd.find((c) => !c.isReal);
  const fx = v.originX + fake.x * v.scale;
  const fy = v.originY + fake.y * v.scale;
  g.onDown({ button: 0, clientX: fx, clientY: fy });
  const freezeActive = Math.abs((g.freezeUntil - virtualNowMs) - 1000) <= 2;
  g.render(virtualNowMs + 200);
  virtualNowMs += 1050; // 1.0秒フリーズ解除後

  // 左クリック本物発見で foundFx / foundEntity / コンフェッティが生成されること
  g.onDown({ button: 0, clientX: rx, clientY: ry });
  const foundTriggered = g.p1Wins === 1 && g.inRoundReveal && Boolean(g.foundFx) && g.foundEntity === g.realEntity && g.particles.length >= 20;

  // ポーズ復帰で foundFx.born が正しく時間シフトすること
  const bornBefore = g.foundFx.born;
  g.setPaused(true);
  virtualNowMs += 400;
  g.setPaused(false);
  const pauseShifted = g.foundFx.born >= bornBefore + 380;

  // 縦長スマホ 390x844 で縦幅大幅拡充、PC 1280x860 で横幅大幅拡充されること＆全4解像度描画OK
  let multiResOk = true;
  let portraitWorldH = 0;
  let pcWorldW = 0;
  for (const [rw, rh] of [[320, 568], [390, 844], [844, 390], [1280, 860]]) {
    cv.width = rw; cv.height = rh; cv.clientWidth = rw; cv.clientHeight = rh;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: rw, height: rh });
    try {
      g.render(virtualNowMs + 120);
      if (rw === 390 && rh === 844) portraitWorldH = g.worldH;
      if (rw === 1280 && rh === 860) pcWorldW = g.worldW;
    } catch (_) { multiResOk = false; }
  }
  const verticalExpanded = portraitWorldH >= 960 && pcWorldW >= 1000;

  // ラウンド2 setupRound() で自動的に「次のお題はコレ!!」ポップが起動すること
  g.setupRound();
  const introStartedOnR2 = g.isRoundIntroActive(virtualNowMs) && g.roundIntro?.roundNum === 2;
  const hasCaptureMethod = typeof g.getCaptureCanvas === 'function' && Boolean(g.getCaptureCanvas());
  g.destroy();

  check(
    'v15.1/v15.4 GAME 05 PixiJS v8 刷新＋お題ポップ2.5秒(R1/R2)＋縦＆PC横拡充＋1秒フリーズ＋4解像度描画OK',
    introStartedOnR1 && stillActiveAt1500 && introStartedOnR2 && noRightClickTrigger && freezeActive && foundTriggered && pauseShifted && verticalExpanded && multiResOk && hasCaptureMethod,
    `r1Intro=${introStartedOnR1}, at1500=${stillActiveAt1500}, r2Intro=${introStartedOnR2}, noRC=${noRightClickTrigger}, freeze=${freezeActive}, found=${foundTriggered}, pauseShift=${pauseShifted}, vertH=${portraitWorldH}, pcW=${pcWorldW}, multiRes=${multiResOk}`
  );
}

// Test 10: v15.5 GAME 05 タワー式ロスターランダム選出＋案1/3/5/6群衆比率＋FOUND!勝者名＆HUD★+1演出
{
  const cv = makeStubCanvas(1280, 860);
  const f1 = makeF('r1', 'ロール');
  const f2 = makeF('r2', 'ウエイト');
  const f3 = makeF('r3', 'パワー');
  const f4 = makeF('r4', 'スピード');
  const g = new FindCloneGame(
    cv,
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { p1Name: 'プレイヤー1', p2Name: 'CPU', rosterPool: [f1, f2, f3, f4], findcloneTargetWins: 3, matchSeed: 2026155 }
  );
  g.running = true;
  g.unlockAfterGo();

  // 1) シャッフルバッグ選出：4ラウンド回して4キャラ全員が重複偏りなく選ばれ、連続同一が出ないこと
  const seenTargets = new Set([g.targetFighter.id]);
  let noConsecutiveDup = true;
  let prevId = g.targetFighter.id;
  for (let r = 0; r < 3; r++) {
    g.setupRound();
    if (g.targetFighter.id === prevId) noConsecutiveDup = false;
    prevId = g.targetFighter.id;
    seenTargets.add(g.targetFighter.id);
  }
  const all4PickedFairly = seenTargets.size === 4 && noConsecutiveDup;

  // 2) 新バリエーション（案1/3/5/6）が75%以上＆旧ポーズ変形が25%以下＆mirrorゼロ＆他キャラ複数乱入
  const fakes = g.crowd.filter((c) => !c.isReal);
  const typesSeen = new Set(fakes.map((c) => c.fakeType));
  const otherCharIds = new Set(fakes.filter((c) => c.fakeType === 'other_char').map((c) => c.fighter?.id));
  const oldPoseCount = fakes.filter((c) => c.fakeType === 'upside_down' || c.fakeType === 'squished').length;
  const noMirror = !typesSeen.has('mirror');
  const noPurple = !typesSeen.has('tint_purple');
  const hasNewPlans = typesSeen.has('disguise_party') && typesSeen.has('disguise_shades') &&
    typesSeen.has('tint_mono') && typesSeen.has('tint_gold') &&
    typesSeen.has('ghost_fade') && typesSeen.has('spin_top') && otherCharIds.size >= 2;
  const ratioBalanced = (oldPoseCount / Math.max(1, fakes.length)) <= 0.25;

  // 3) 発見演出：scorePopFx（HUD★キラッ＆★+1!!）＋foundFx.winnerName（FOUND!上プレイヤー名）＋ポーズシフト
  virtualNowMs += 2600;
  g.claimRealTarget('p1');
  const scoreFxOk = Boolean(g.scorePopFx && g.scorePopFx.winnerKey === 'p1' && g.scorePopFx.starIndex === 0);
  const foundNameOk = g.foundFx?.winnerName === 'プレイヤー1';
  const sBorn = g.scorePopFx.born;
  g.setPaused(true);
  virtualNowMs += 300;
  g.setPaused(false);
  const scorePauseShift = g.scorePopFx.born >= sBorn + 280;

  let renderOk = true;
  try { g.render(virtualNowMs + 150); } catch (_) { renderOk = false; }
  g.destroy();

  check(
    'v15.5/v15.6 GAME 05 ロスターシャッフル出題＋案1/3(紫廃止)/5/6新バリエーション(旧<=25%)＋FOUND!勝者名＆HUD★+1演出OK',
    all4PickedFairly && noMirror && noPurple && hasNewPlans && ratioBalanced && scoreFxOk && foundNameOk && scorePauseShift && renderOk,
    `fair=${all4PickedFairly}(seen=${seenTargets.size}), noMirror=${noMirror}, noPurple=${noPurple}, newPlans=${hasNewPlans}(others=${otherCharIds.size}), oldRatio=${(oldPoseCount/Math.max(1,fakes.length)).toFixed(2)}, scoreFx=${scoreFxOk}, foundName=${foundNameOk}, shift=${scorePauseShift}, render=${renderOk}`
  );
}

console.log(`\n結果: ${pass} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
