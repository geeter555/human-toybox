/**
 * タイマンボコスカ乱闘（GAME 03 v9.0）3すくみ・4タイプ特性＆必殺技・プロフィール画像・全ステージ自動回帰テスト
 *
 * 実コード（src/game_ragdoll.js の RagdollBrawlGame 本番クラス）を Node.js 上で直接実行し、
 * 改修時のデグレードを自動検出します。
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

function makeStubCanvas(w = 844, h = 330) {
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

let virtualNowMs = 30000;
const origPerf = globalThis.performance;
Object.defineProperty(globalThis, 'performance', {
  configurable: true,
  value: {
    now: () => virtualNowMs,
    timeOrigin: origPerf?.timeOrigin || Date.now()
  }
});

const { RagdollBrawlGame, getRagdollSpProfile } = await import('../src/game_ragdoll.js');
const { ACTION_POSE_KEYS, getFighterActionDrawable } = await import('../src/cutout.js');
const { resolvePlayerAvatar } = await import('../src/profile_avatar.js');
const { COMMENTARY_VOICE_ENABLED } = await import('../src/audio.js');
const { sanitizeRagdollLayout, RAGDOLL_LAYOUT_PRESETS, getDefaultRagdollLayout } = await import('../src/ragdoll_layout.js');

function makeFighter(id, title, stats = { weight: 65, power: 68, speed: 65, spin: 65 }) {
  return {
    id,
    title,
    stats,
    actionDataUrls: {},
    actionImgs: {}
  };
}

const F_POWER = () => makeFighter('fp', 'パワー型', { weight: 60, power: 92, speed: 60, spin: 60 });
const F_WEIGHT = () => makeFighter('fw', 'ヘビー型', { weight: 92, power: 60, speed: 60, spin: 60 });
const F_SPEED = () => makeFighter('fs', 'スピード型', { weight: 60, power: 60, speed: 92, spin: 60 });
const F_ROLL = () => makeFighter('fr', 'ロール型', { weight: 60, power: 60, speed: 60, spin: 92 });

function createMatch(stage = 'standard', extraOpts = {}) {
  const canvas = makeStubCanvas(844, 330);
  const f1 = extraOpts.f1 || makeFighter('f1', 'テスト1P');
  const f2 = extraOpts.f2 || makeFighter('f2', 'テスト2P');
  const events = { finishes: [], spUpdates: [] };
  const g = new RagdollBrawlGame(
    canvas,
    f1,
    f2,
    {
      onFinish: (title, didWin) => events.finishes.push({ title, didWin }),
      onRagdollSpState: (st) => events.spUpdates.push(st)
    },
    {
      isLocal2P: true,
      ragdollTargetWins: extraOpts.targetWins || 2,
      ragdollStage: stage,
      ...extraOpts
    }
  );
  g.start();
  g.unlockAfterGo();
  g.p1.x = 440;
  g.p2.x = 560;
  return { g, events };
}

function advanceMs(g, ms, stepMs = 1000 / 60) {
  const steps = Math.ceil(ms / stepMs);
  for (let i = 0; i < steps; i++) {
    virtualNowMs += stepMs;
    if (g.spCutin) {
      g.updateSpCutin(virtualNowMs);
      continue;
    }
    if (g.finishZoom && virtualNowMs - g.finishZoom.startAt >= g.finishZoom.dur) {
      g.finishZoom = null;
    }
    if (!g.readyLocked && !g.finished && virtualNowMs >= g.hitStopUntil && virtualNowMs >= g.roundPauseUntil) {
      g.updateCpuAI(virtualNowMs);
      g.stepPhysics(virtualNowMs);
    }
  }
}

const failures = [];
let passCount = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passCount++;
    console.log(`  [PASS] ${name}`);
  } else {
    failures.push(`${name}${detail ? ` -> ${detail}` : ''}`);
    console.error(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

console.log('=== GAME 03 タイマンボコスカ乱闘 v9.0 自動回帰テスト ===');

// Test 1: 3すくみ① 殴る ＞ 蹴る
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  g.triggerAction('p2', 'kick');
  advanceMs(g, 380);
  const hasInterrupt = g.popups.some((p) => String(p.text).includes('割り込み'));
  check(
    '3すくみ①：殴るが蹴りの予備動作を割り込み潰し（割り込み!!）',
    g.p2.damage > 0 && g.p1.damage === 0 && hasInterrupt,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, interrupt=${hasInterrupt}`
  );
  g.destroy();
}

// Test 2: 3すくみ② 蹴る ＞ ガード
{
  const { g } = createMatch('standard');
  g.triggerAction('p2', 'guard');
  advanceMs(g, 40);
  g.triggerAction('p1', 'kick');
  advanceMs(g, 480);
  const hasBreak = g.popups.some((p) => String(p.text).includes('ガードブレイク'));
  check(
    '3すくみ②：蹴りがガードを粉砕（ガードブレイク!!＋大ダメージ）',
    g.p2.damage >= 24 && g.p1.damage === 0 && hasBreak,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, break=${hasBreak}`
  );
  g.destroy();
}

// Test 3: 3すくみ③ ガード ＞ 殴る
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'guard');
  advanceMs(g, 40);
  g.triggerAction('p2', 'punch');
  advanceMs(g, 360);
  const hasCounter = g.popups.some((p) => String(p.text).includes('真顔カウンター'));
  check(
    '3すくみ③：ガードが殴りを完全防御→真顔カウンター＋SP大量獲得',
    g.p1.damage === 0 && g.p1.spGauge >= 20 && hasCounter,
    `p1Dmg=${g.p1.damage}, p1Sp=${g.p1.spGauge}, counter=${hasCounter}`
  );
  g.destroy();
}

// Test 4: 同時同技の相殺クラッシュ
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  g.triggerAction('p2', 'punch');
  advanceMs(g, 340);
  const hasClash = g.popups.some((p) => String(p.text).includes('相殺クラッシュ'));
  check(
    '同時同技（殴る×殴る）で相殺クラッシュ＆双方SPチャージ',
    g.p1.damage === 0 && g.p2.damage === 0 && g.p1.spGauge > 0 && g.p2.spGauge > 0 && hasClash,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, clash=${hasClash}`
  );
  g.destroy();
}

// Test 5: 4タイプ別パッシブ特性がゲームシステムに確実に効いているか検証
{
  const { g: gPow } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  const { g: gWgt } = createMatch('standard', { f1: F_SPEED(), f2: F_WEIGHT() });
  const { g: gRoll } = createMatch('standard', { f1: F_ROLL(), f2: F_SPEED() });

  const tSpd = gWgt.getActionTimings(gWgt.p1, 'punch');
  const tPow = gPow.getActionTimings(gPow.p1, 'punch');
  const tGuardWgt = gWgt.getActionTimings(gWgt.p2, 'guard');
  const tGuardSpd = gPow.getActionTimings(gPow.p2, 'guard');

  gRoll.addSpGauge(gRoll.p1, 20);
  gPow.addSpGauge(gPow.p1, 20);

  check(
    '4タイプ別パッシブ：SPEED最速発生＆硬直短縮 / WEIGHTガード延長 / ROLL SP増加+30%',
    tSpd.startupMs < tPow.startupMs &&
    tSpd.recoveryMs < tPow.recoveryMs &&
    tGuardWgt.activeMs > tGuardSpd.activeMs &&
    gRoll.p1.spGauge > gPow.p1.spGauge + 4,
    `spdSt=${tSpd.startupMs}<powSt=${tPow.startupMs}, wgtGuard=${tGuardWgt.activeMs}>${tGuardSpd.activeMs}, rollSp=${gRoll.p1.spGauge.toFixed(1)}>${gPow.p1.spGauge.toFixed(1)}`
  );
  gPow.destroy(); gWgt.destroy(); gRoll.destroy();
}

// Test 6: 全4タイプ別 SP必殺技（POWER / WEIGHT+アーマー / SPEED連打+SP還元 / ROLLサイクロン投げ）
{
  // 6a: POWER ギガインパクト正拳突き
  const { g: gp } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gp.p1.spGauge = 100;
  gp.triggerAction('p1', 'sp');
  advanceMs(gp, 520);
  gp.triggerAction('p2', 'guard');
  advanceMs(gp, 420);
  check(
    'POWER SP「ギガインパクト正拳突き」：ガード貫通＆超高火力（>=38%）',
    getRagdollSpProfile(gp.p1.fighter).key === 'power' && gp.p2.damage >= 38 && gp.p1.damage === 0,
    `p2Dmg=${gp.p2.damage}`
  );
  gp.destroy();

  // 6b: WEIGHT どすこいアースクエイク（＋6秒スーパーアーマー）
  const { g: gw } = createMatch('standard', { f1: F_WEIGHT(), f2: F_POWER() });
  gw.p1.spGauge = 100;
  gw.triggerAction('p1', 'sp');
  advanceMs(gw, 520);
  advanceMs(gw, 420);
  const armorActive = gw.p1.armorUntil > virtualNowMs + 3000;
  check(
    'WEIGHT SP「どすこいアースクエイク」：命中＆6秒間の金剛スーパーアーマー発動',
    gw.p2.damage >= 30 && armorActive,
    `p2Dmg=${gw.p2.damage}, armorActive=${armorActive}`
  );
  gw.destroy();

  // 6c: SPEED 音速メテオラッシュ（4連打＋SP25%還元）
  const { g: gs } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gs.p1.spGauge = 100;
  gs.triggerAction('p1', 'sp');
  advanceMs(gs, 520);
  advanceMs(gs, 880);
  check(
    'SPEED SP「音速メテオラッシュ」：連続コンボ大ダメージ＋SP25%還元',
    gs.p2.damage >= 40 && gs.p1.spGauge >= 24,
    `p2Dmg=${gs.p2.damage}, p1SpRefund=${gs.p1.spGauge.toFixed(1)}`
  );
  gs.destroy();

  // 6d: ROLL 大回転サイクロン投げ（空中旋回→最寄り崖外へ投げ）
  const { g: gr } = createMatch('standard', { f1: F_ROLL(), f2: F_POWER() });
  gr.p1.x = 610; // 右端寄りに配置 → 右方向へ投げるはず！
  gr.p2.x = 520;
  gr.p1.spGauge = 100;
  gr.triggerAction('p1', 'sp');
  advanceMs(gr, 520);
  advanceMs(gr, 1200);
  check(
    'ROLL SP「大回転サイクロン投げ」：掴み大回転後に最寄り崖方向へ豪快投げ',
    gr.p2.damage >= 34 && gr.p2.x > 650,
    `p2Dmg=${gr.p2.damage}, p2X=${gr.p2.x.toFixed(1)}`
  );
  gr.destroy();
}

// Test 7: 0%から1発即死しない黄金バランス＆フィニッシュズーム非誤爆
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  advanceMs(g, 1600);
  check(
    '黄金バランス：0%から通常殴り1発で即場外KOせず白熱ラリーが続く',
    g.p1Wins === 0 && g.p2Wins === 0 && !g.finishZoom,
    `p1Wins=${g.p1Wins}, p2Wins=${g.p2Wins}, zoom=${Boolean(g.finishZoom)}`
  );
  g.destroy();

  let zoomTriggeredCount = 0;
  let falseZoomCount = 0;
  for (const stage of ['standard', 'ice', 'narrow']) {
    for (const dmg of [75, 115, 155]) {
      for (const fMaker of [F_POWER, F_WEIGHT, F_SPEED, F_ROLL]) {
        const { g: m } = createMatch(stage, { targetWins: 1, f1: fMaker(), f2: F_SPEED() });
        m.p2.damage = dmg;
        m.p2.x = stage === 'narrow' ? 620 : 680;
        m.p1.x = m.p2.x - 110;
        m.p1.spGauge = 100;
        m.triggerAction('p1', 'sp');
        advanceMs(m, 520);
        let sawZoom = false;
        for (let step = 0; step < 340; step++) {
          advanceMs(m, 1000 / 60);
          if (m.finishZoom) sawZoom = true;
          if (m.finished) break;
        }
        if (sawZoom) {
          zoomTriggeredCount++;
          if (!m.finished && m.p1Wins === 0) falseZoomCount++;
        }
        m.destroy();
      }
    }
  }
  check(
    `フィニッシュズーム非誤爆検証（全3ステージ×4タイプSP：発動${zoomTriggeredCount}回・詐欺ズーム0件）`,
    zoomTriggeredCount >= 8 && falseZoomCount === 0,
    `triggered=${zoomTriggeredCount}, falseZooms=${falseZoomCount}`
  );
}

// Test 8: 公正な同時場外判定＆全3ステージ描画NaNゼロ
{
  const { g } = createMatch('standard', { targetWins: 1 });
  g.p1.x = -120;
  g.p2.x = 1060;
  g.checkBlastKO(virtualNowMs);
  check(
    '公正な同時場外判定：より深く場外へ出た側を敗者とする',
    g.p2Wins === 1 && g.p1Wins === 0 && g.finished,
    `p1Wins=${g.p1Wins}, p2Wins=${g.p2Wins}, finished=${g.finished}`
  );
  g.destroy();

  let nanFound = false;
  let drawOk = true;
  for (const stage of ['standard', 'ice', 'narrow']) {
    const { g: m } = createMatch(stage, { isLocal2P: false, targetWins: 1, f1: F_ROLL(), f2: F_WEIGHT() });
    for (const [vw, vh] of [[1280, 760], [844, 330]]) {
      m.canvas.clientWidth = vw;
      m.canvas.clientHeight = vh;
      try { m.render(virtualNowMs); } catch (err) { drawOk = false; console.error(err); }
    }
    for (let i = 0; i < 180; i++) {
      if (i % 35 === 0) m.actionPunch();
      if (i % 55 === 20) m.actionKick();
      if (i % 70 === 40) m.actionGuard();
      advanceMs(m, 1000 / 60);
      if (!Number.isFinite(m.p1.x) || !Number.isFinite(m.p1.y) || !Number.isFinite(m.p2.x) || !Number.isFinite(m.p2.y)) {
        nanFound = true;
        break;
      }
    }
    m.destroy();
  }
  check(
    '全3ステージ（標準/氷/狭小）CPU対戦シミュレーション＆PC/スマホ横画面描画でNaNゼロ',
    !nanFound && drawOk,
    `nanFound=${nanFound}, drawOk=${drawOk}`
  );
}

// Test 9: プロフィール画像フォールバック＆実況音声OFF＆技ポーズAPI検証
{
  const fakeProfile = { complete: true, naturalWidth: 256, width: 256, height: 256 };
  const fakeFighterImg = { complete: true, naturalWidth: 512, width: 512, height: 512 };
  const f = makeFighter('custom1', '技持ちキャラ');
  f.img = fakeFighterImg;
  f.actionImgs.kick = fakeFighterImg;

  const avWithProfile = resolvePlayerAvatar(fakeProfile, f, false);
  const avWithoutProfile = resolvePlayerAvatar(null, f, false);
  check(
    'プレイヤー画像：登録時はプレイヤー画像・未登録時は出場キャラへ自動フォールバック＋実況音声OFF確認',
    avWithProfile.isProfile && avWithProfile.img === fakeProfile &&
    !avWithoutProfile.isProfile && avWithoutProfile.img === fakeFighterImg &&
    COMMENTARY_VOICE_ENABLED === false &&
    ACTION_POSE_KEYS.join(',') === 'punch,kick,guard' &&
    getFighterActionDrawable(f, 'kick') === fakeFighterImg &&
    getFighterActionDrawable(f, 'punch') === null,
    `voiceEnabled=${COMMENTARY_VOICE_ENABLED}`
  );

  // Test 10: 透過丸ボタン配置のサニタイズ＆3プリセット検証
  const defL = getDefaultRagdollLayout();
  const clamped = sanitizeRagdollLayout({
    scale: 9.9,
    opacity: 0.05,
    buttons: { punch: { x: 999, y: -50 }, kick: { x: -10, y: 120 } }
  });
  check(
    '透過丸ボタン配置カスタム：極端な座標・サイズ・透過度が安全範囲へ自動クランプ＆3プリセット存在',
    Object.keys(RAGDOLL_LAYOUT_PRESETS).length === 3 &&
    defL.buttons.guard.x < 30 && defL.buttons.punch.x > 60 &&
    clamped.scale === 1.35 && clamped.opacity === 0.35 &&
    clamped.buttons.punch.x === 93 && clamped.buttons.punch.y === 20 &&
    clamped.buttons.kick.x === 7 && clamped.buttons.kick.y === 88,
    JSON.stringify(clamped)
  );
}

console.log(`\n結果: ${passCount} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
