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

  // 2.5) 3D迫り壁フィット判定（低空ジャンプバー＋実写シルエット壁＆双方向30°スナップ回転）
  const lowBarWall = { type: 'low_bar', barH: 64, z: 0.01 };
  g.lanes.p1.x = 0; g.lanes.p1.angle = 0; g.lanes.p1.jumpY = 0;
  const groundHitsBar = g.evaluateFighterFitsWall(f1, g.lanes.p1, lowBarWall) === false;
  g.lanes.p1.jumpY = 82; // 低めジャンプ到達高度(約86px)以内でクリアできること！
  const jumpClearsBar = g.evaluateFighterFitsWall(f1, g.lanes.p1, lowBarWall) === true;

  const silWall = {
    type: 'photo_silhouette',
    holeX: 30,
    holeCenterH: 58,
    tiltRad: -Math.PI / 6, // -30°
    fitToleranceX: 44,
    fitToleranceH: 44,
    fitToleranceAng: 0.44,
    z: 0.01
  };
  g.lanes.p1.x = 30; g.lanes.p1.jumpY = 0; g.lanes.p1.angle = Math.PI / 3; // +60° → 90°ズレで不一致
  const silRejectWrongAng = g.evaluateFighterFitsWall(f1, g.lanes.p1, silWall) === false;
  g.lanes.p1.angle = 0;
  g.rotateLeft('p1'); // 1タップで厳密 -30° スナップ！
  const rotLeftExact = Math.abs(g.lanes.p1.angle - (-Math.PI / 6)) < 1e-6;
  const silSnapFits = g.evaluateFighterFitsWall(f1, g.lanes.p1, silWall) === true;
  g.rotateRight('p1'); // 1タップで厳密 0° に戻る！
  const rotRightExact = Math.abs(g.lanes.p1.angle) < 1e-6;
  const wall3dFitOk = groundHitsBar && jumpClearsBar && silRejectWrongAng && rotLeftExact && silSnapFits && rotRightExact;

  // 2.8) 2枚目の壁は必ず目玉の「実写シルエット壁」＆無限耐久30ウェーブ連続スポーンで
  //      天空アーチ/空中シルエットが一切出ず、全傾き角度が厳密30°刻みであること！
  g.wallIndex = 1;
  g.spawnNextWall();
  const secondIsPhotoSilhouette = g.currentWall?.type === 'photo_silhouette';
  let noAerialOrSkyArch = true;
  let allAngles30Deg = true;
  const deg30 = Math.PI / 6;
  for (let i = 0; i < 30; i++) {
    g.spawnNextWall();
    const w = g.currentWall;
    if (w.type === 'sky_arch') noAerialOrSkyArch = false;
    if (w.type === 'photo_silhouette' && (w.holeCenterH > 62 || w.cpuNeedsJump)) noAerialOrSkyArch = false;
    if (w.type === 'photo_silhouette' || w.type === 'tilted_slot') {
      const rem = Math.abs((w.tiltRad / deg30) - Math.round(w.tiltRad / deg30));
      if (rem > 1e-5) allAngles30Deg = false;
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
    'GAME 04 3Dカベ穴：無限耐久＋双方向30°回転＋2連ハードル＆サメ背ビレ＋サドンデス延長READY/GO＋全7壁描画OK',
    blockedWhilePaused && movedAfterResume && lockOk && noHijack && wall3dFitOk && secondIsPhotoSilhouette && noAerialOrSkyArch && allAngles30Deg && v132ExtrasOk && heartTieBreakOk && renderOk,
    `pause=${blockedWhilePaused}/${movedAfterResume}, lock=${lockOk}, noHijack=${noHijack}, wall3d=${wall3dFitOk}, sil2nd=${secondIsPhotoSilhouette}, noAerial=${noAerialOrSkyArch}, ang30=${allAngles30Deg}, v132=${v132ExtrasOk}, tieBreak=${heartTieBreakOk}, render=${renderOk}`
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

  // v14.1 上スワイプしてもジャンプ暴発しないこと（ジャンプはボタン専用！）
  g14.lanes.p1.jumpY = 0; g14.lanes.p1.jumpVy = 0;
  g14.render(virtualNowMs);
  g14.onDown({ cancelable: true, preventDefault() {}, clientX: 200, clientY: 500 });
  g14.onMove({ cancelable: true, preventDefault() {}, clientX: 240, clientY: 380 }); // 上方向へ120pxドラッグ！
  g14.onUp({});
  const noSwipeJump = g14.lanes.p1.jumpY === 0 && g14.lanes.p1.jumpVy === 0;
  g14.destroy();

  check(
    'v14.0/v14.1 GAME 04 案B刷新：トンネル奥スタート＋赤黄水マット3色＋爆速基準5回毎加速＋上スワイプジャンプ廃止',
    spawnedFarInTunnel && only3Colors && all3ColorsSeen && allSharksPatrol && stepSpeedOk && noSwipeJump,
    `z=${spawnedFarInTunnel}, colors=${Array.from(colorSet).join('/')}, patrol=${allSharksPatrol}, spds=[${spd0.toFixed(5)},${spd4.toFixed(5)},${spd5.toFixed(5)},${spd10.toFixed(5)}], noSwipeJump=${noSwipeJump}`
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
  gSil.lanes.p1.x = p1Slot.holeX; gSil.lanes.p1.angle = p1Slot.tiltRad; gSil.lanes.p1.jumpY = 0;
  const p1FitsOwn = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, tw) === true;
  gSil.lanes.p1.x = p2Slot.holeX; gSil.lanes.p1.angle = p2Slot.tiltRad;
  const p1RejectsOpp = gSil.evaluateFighterFitsWall(f1, gSil.lanes.p1, tw) === false;
  gSil.lanes.p2.x = p2Slot.holeX; gSil.lanes.p2.angle = p2Slot.tiltRad; gSil.lanes.p2.jumpY = 0;
  const p2FitsOwn = gSil.evaluateFighterFitsWall(f2, gSil.lanes.p2, tw) === true;
  gSil.lanes.p2.x = p1Slot.holeX; gSil.lanes.p2.angle = p1Slot.tiltRad;
  const p2RejectsOpp = gSil.evaluateFighterFitsWall(f2, gSil.lanes.p2, tw) === false;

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
  gMirror.lanes.p1.x = mw.twinHoles[0].holeX; gMirror.lanes.p1.angle = mw.twinHoles[0].tiltRad; gMirror.lanes.p1.jumpY = 0;
  const mirrorFit0 = gMirror.evaluateFighterFitsWall(f1, gMirror.lanes.p1, mw) === true;
  gMirror.lanes.p1.x = mw.twinHoles[1].holeX; gMirror.lanes.p1.angle = mw.twinHoles[1].tiltRad;
  const mirrorFit1 = gMirror.evaluateFighterFitsWall(f1, gMirror.lanes.p1, mw) === true;
  gMirror.destroy();

  // actionコース：ハードル・2連ハードル・サメ背ビレのみ出題されること
  const gAct = new WallHoleGame(
    makeStubCanvas(720, 720),
    f1,
    f2,
    { onTurn() {}, onFinish() {} },
    { isLocal2P: false, wallholeCourse: 'action', wallholeLives: 3, matchSeed: 2026144 }
  );
  let allActionOnly = true;
  const actTypes = new Set();
  for (let i = 0; i < 20; i++) {
    const wt = gAct.currentWall.type;
    actTypes.add(wt);
    if (!['low_bar', 'double_hurdle', 'shark_fin'].includes(wt)) allActionOnly = false;
    gAct.spawnNextWall();
  }
  gAct.destroy();

  check(
    'v14.2 GAME 04 新ルール（出題コース/ライフ♡1・♡5）＆ツイン並列白枠シルエット壁（自穴判定＆左右ランダム）',
    lives5InitOk && lives1InitOk && allSilhouette && twinSepOk && sawLeftP1 && sawRightP1 &&
      p1FitsOwn && p1RejectsOpp && p2FitsOwn && p2RejectsOpp && mirrorFit0 && mirrorFit1 &&
      allActionOnly && actTypes.size >= 2 && lives5RenderOk,
    `l5=${lives5InitOk}, l1=${lives1InitOk}, sil=${allSilhouette}, sep=${twinSepOk}, lr=${sawLeftP1}/${sawRightP1}, fit=${p1FitsOwn}/${p1RejectsOpp}/${p2FitsOwn}/${p2RejectsOpp}, mirror=${mirrorFit0}/${mirrorFit1}, act=${allActionOnly}(${Array.from(actTypes).join(',')}), r5=${lives5RenderOk}`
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

console.log(`\n結果: ${pass} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
