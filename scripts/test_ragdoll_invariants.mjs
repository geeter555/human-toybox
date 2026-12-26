/**
 * 真顔ハリセン大乱闘（GAME 03 v8.0）3すくみ・SP無敵・フィニッシュズーム・全ステージ自動回帰テスト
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

const { RagdollBrawlGame } = await import('../src/game_ragdoll.js');
const { ACTION_POSE_KEYS, getFighterActionDrawable } = await import('../src/cutout.js');

function makeFighter(id, title, stats = { weight: 65, power: 68, speed: 65, spin: 65 }) {
  return {
    id,
    title,
    stats,
    actionDataUrls: {},
    actionImgs: {}
  };
}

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
  // 近接レンジへ即配置して純粋な読み合いをテスト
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

console.log('=== GAME 03 真顔ハリセン大乱闘 v8.0 自動回帰テスト ===');

// Test 1: 3すくみ① 殴る ＞ 蹴る（割り込み潰し）
{
  const { g } = createMatch('standard');
  const ok1 = g.triggerAction('p1', 'punch');
  const ok2 = g.triggerAction('p2', 'kick');
  advanceMs(g, 380);
  const hasInterruptPopup = g.popups.some((p) => String(p.text).includes('割り込み'));
  check(
    '3すくみ①：殴るが蹴りの予備動作を割り込み潰し（割り込み!!）',
    ok1 && ok2 && g.p2.damage > 0 && g.p1.damage === 0 && hasInterruptPopup,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, interrupt=${hasInterruptPopup}`
  );
  g.destroy();
}

// Test 2: 3すくみ② 蹴る ＞ ガード（ガードブレイク!!）
{
  const { g } = createMatch('standard');
  g.triggerAction('p2', 'guard');
  advanceMs(g, 40);
  g.triggerAction('p1', 'kick');
  advanceMs(g, 480);
  const hasBreakPopup = g.popups.some((p) => String(p.text).includes('ガードブレイク'));
  check(
    '3すくみ②：蹴りがガードを粉砕（ガードブレイク!!＋大ダメージ）',
    g.p2.damage >= 24 && g.p1.damage === 0 && hasBreakPopup,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, break=${hasBreakPopup}`
  );
  g.destroy();
}

// Test 3: 3すくみ③ ガード ＞ 殴る（真顔カウンター!!＋SP大幅チャージ）
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'guard');
  advanceMs(g, 40);
  g.triggerAction('p2', 'punch');
  advanceMs(g, 360);
  const hasCounterPopup = g.popups.some((p) => String(p.text).includes('真顔カウンター'));
  check(
    '3すくみ③：ガードが殴りを完全防御→真顔カウンター＋SP大量獲得',
    g.p1.damage === 0 && g.p1.spGauge >= 20 && hasCounterPopup && g.p2.stunUntil > virtualNowMs - 500,
    `p1Dmg=${g.p1.damage}, p1Sp=${g.p1.spGauge}, counter=${hasCounterPopup}`
  );
  g.destroy();
}

// Test 4: 同時同技の相殺クラッシュ
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  g.triggerAction('p2', 'punch');
  advanceMs(g, 340);
  const hasClashPopup = g.popups.some((p) => String(p.text).includes('相殺クラッシュ'));
  check(
    '同時同技（殴る×殴る）で相殺クラッシュ＆双方SPチャージ',
    g.p1.damage === 0 && g.p2.damage === 0 && g.p1.spGauge > 0 && g.p2.spGauge > 0 && hasClashPopup,
    `p1Dmg=${g.p1.damage}, p2Dmg=${g.p2.damage}, p1Sp=${g.p1.spGauge}, clash=${hasClashPopup}`
  );
  g.destroy();
}

// Test 5: SP必殺（100%）は3すくみ無視の無敵＆ガード貫通！
{
  const { g } = createMatch('standard');
  g.p1.spGauge = 100;
  g.notifySpUI();
  const fired = g.triggerAction('p1', 'sp');
  const hadCutin = Boolean(g.spCutin);
  advanceMs(g, 520); // 500msカットイン明けに無敵SP攻撃開始
  g.triggerAction('p2', 'guard');
  advanceMs(g, 420);
  const hasSpPopup = g.popups.some((p) => String(p.text).includes('黄金ハリセン'));
  check(
    'SP必殺（100%）はカットイン後にガード貫通・超特大ダメージ炸裂',
    fired && hadCutin && g.p2.damage >= 34 && g.p1.damage === 0 && hasSpPopup,
    `fired=${fired}, cutin=${hadCutin}, p2Dmg=${g.p2.damage}, spPop=${hasSpPopup}`
  );
  g.destroy();
}

// Test 6: 0%から1発即死しない黄金バランス＆フィニッシュズーム非誤爆（詐欺ズーム0件）
{
  // 6a: 0%での通常殴り1発で即死＆誤ズームしない
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  advanceMs(g, 1600);
  check(
    '黄金バランス：0%から通常殴り1発で即場外KOせず白熱ラリーが続く',
    g.p1Wins === 0 && g.p2Wins === 0 && !g.finishZoom,
    `p1Wins=${g.p1Wins}, p2Wins=${g.p2Wins}, zoom=${Boolean(g.finishZoom)}`
  );
  g.destroy();

  // 6b: 全3ステージで finishZoom が発動したケースは100%場外KOへ到達する（詐欺ズーム0件）
  let zoomTriggeredCount = 0;
  let falseZoomCount = 0;
  for (const stage of ['standard', 'ice', 'narrow']) {
    for (const dmg of [60, 95, 130, 175]) {
      for (const act of ['kick', 'sp']) {
        const { g: m } = createMatch(stage, { targetWins: 1 });
        m.p2.damage = dmg;
        m.p2.x = stage === 'narrow' ? 620 : 680;
        m.p1.x = m.p2.x - 110;
        if (act === 'sp') {
          m.p1.spGauge = 100;
          m.triggerAction('p1', 'sp');
          advanceMs(m, 520);
        } else {
          m.triggerAction('p1', 'kick');
        }
        let sawZoom = false;
        for (let step = 0; step < 300; step++) {
          advanceMs(m, 1000 / 60);
          if (m.finishZoom) sawZoom = true;
          if (m.finished) break;
        }
        if (sawZoom) {
          zoomTriggeredCount++;
          if (!m.finished && m.p1Wins === 0) {
            falseZoomCount++;
          }
        }
        m.destroy();
      }
    }
  }
  check(
    `フィニッシュズーム非誤爆検証（全3ステージ×各%帯：発動${zoomTriggeredCount}回・詐欺ズーム0件）`,
    zoomTriggeredCount >= 6 && falseZoomCount === 0,
    `triggered=${zoomTriggeredCount}, falseZooms=${falseZoomCount}`
  );
}

// Test 7: 公正な同時場外判定（Double-KO）＆全3ステージ描画・NaNゼロ検証
{
  const { g } = createMatch('standard', { targetWins: 1 });
  g.p1.x = -120; // より大きく左場外
  g.p2.x = 1060; // 右場外だがP1より浅い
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
    const { g: m } = createMatch(stage, { isLocal2P: false, targetWins: 1 });
    for (const [vw, vh] of [[1280, 760], [844, 330]]) {
      m.canvas.clientWidth = vw;
      m.canvas.clientHeight = vh;
      try {
        m.render(virtualNowMs);
      } catch (err) {
        drawOk = false;
        console.error('draw error:', stage, vw, vh, err);
      }
    }
    for (let i = 0; i < 180; i++) {
      if (i % 35 === 0) m.actionPunch();
      if (i % 55 === 20) m.actionKick();
      if (i % 70 === 40) m.actionGuard();
      virtualNowMs += 1000 / 60;
      m.stepPhysics(virtualNowMs);
      if (
        !Number.isFinite(m.p1.x) || !Number.isFinite(m.p1.y) ||
        !Number.isFinite(m.p2.x) || !Number.isFinite(m.p2.y)
      ) {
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

// Test 8: カスタム技ポーズ優先表示＆未登録フォールバック検証
{
  const fakeCustomImg = { complete: true, naturalWidth: 256, width: 256, height: 256 };
  const f = makeFighter('custom1', '技持ちキャラ');
  f.actionImgs.kick = fakeCustomImg;
  const kickDrawable = getFighterActionDrawable(f, 'kick');
  const punchDrawable = getFighterActionDrawable(f, 'punch');
  check(
    'カスタム技ポーズAPI：登録済技は専用画像を返し未登録技はnull（自動変形へフォールバック）',
    ACTION_POSE_KEYS.join(',') === 'punch,kick,guard' && kickDrawable === fakeCustomImg && punchDrawable === null,
    `keys=${ACTION_POSE_KEYS.join(',')}`
  );
}

console.log(`\n結果: ${passCount} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
