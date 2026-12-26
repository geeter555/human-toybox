/**
 * タイマンボコスカ乱闘（GAME 03 v11.0 本格HP制・穴なし地続き・ビッグキャラ2D格ゲー）自動回帰テスト
 *
 * 実コード（src/game_ragdoll.js の RagdollBrawlGame 本番クラス）を Node.js 上で直接実行し、
 * 3すくみ・瞬時カウンター・HP0決着・壁バウンド・4タイプ特性＆必殺技のデグレードを自動検出します。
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

function makeStubCanvas(w = 844, h = 390) {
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
  return { id, title, stats, actionDataUrls: {}, actionImgs: {} };
}

const F_POWER = () => makeFighter('fp', 'パワー型', { weight: 60, power: 92, speed: 60, spin: 60 });
const F_WEIGHT = () => makeFighter('fw', 'ヘビー型', { weight: 92, power: 60, speed: 60, spin: 60 });
const F_SPEED = () => makeFighter('fs', 'スピード型', { weight: 60, power: 60, speed: 92, spin: 60 });
const F_ROLL = () => makeFighter('fr', 'ロール型', { weight: 60, power: 60, speed: 60, spin: 92 });

function createMatch(stage = 'standard', extraOpts = {}) {
  const canvas = makeStubCanvas(844, 390);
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
  g.p1.x = 390;
  g.p2.x = 610;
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

console.log('=== GAME 03 タイマンボコスカ乱闘 v11.0（HP制・地続き格ゲー）自動回帰テスト ===');

// Test 1: 3すくみ① 殴る ＞ 蹴る（割り込みカウンター!!）
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  g.triggerAction('p2', 'kick');
  advanceMs(g, 360);
  const hasInterrupt = g.popups.some((p) => String(p.text).includes('COUNTER'));
  check(
    '3すくみ①：殴るが蹴り予備動作を潰して割り込みカウンター（HP削り＋無傷）',
    g.p2.hp < g.p2.maxHp && g.p1.hp === g.p1.maxHp && hasInterrupt,
    `p1Hp=${g.p1.hp}/${g.p1.maxHp}, p2Hp=${g.p2.hp}/${g.p2.maxHp}, interrupt=${hasInterrupt}`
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
  const hasBreak = g.popups.some((p) => String(p.text).includes('BREAK')) && g.shards.length > 0;
  const dealt = g.p2.maxHp - g.p2.hp;
  check(
    '3すくみ②：蹴りがガードを粉砕（ガードブレイク!! 20HP以上大ダメージ）',
    dealt >= 20 && g.p1.hp === g.p1.maxHp && hasBreak,
    `dealt=${dealt}, break=${hasBreak}`
  );
  g.destroy();
}

// Test 3: 3すくみ③ ガード ＞ 殴る（ジャストカウンター反撃!!）
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'guard');
  advanceMs(g, 40);
  g.triggerAction('p2', 'punch');
  advanceMs(g, 360);
  const hasCounter = g.popups.some((p) => String(p.text).includes('COUNTER'));
  check(
    '3すくみ③：ガードが殴りを完全防御→ジャストカウンター反撃（相手HP減少＆SP大量獲得）',
    g.p1.hp === g.p1.maxHp && g.p2.hp < g.p2.maxHp && g.p1.spGauge >= 24 && hasCounter,
    `p1Hp=${g.p1.hp}, p2Hp=${g.p2.hp}, p1Sp=${g.p1.spGauge}, counter=${hasCounter}`
  );
  g.destroy();
}

// Test 4: 同時同技の相殺クラッシュ
{
  const { g } = createMatch('standard');
  g.triggerAction('p1', 'punch');
  g.triggerAction('p2', 'punch');
  advanceMs(g, 320);
  const hasClash = g.popups.some((p) => String(p.text).includes('CLASH'));
  check(
    '同時同技（殴る×殴る）で相殺クラッシュ（双方ノーダメ＋SPチャージ）',
    g.p1.hp === g.p1.maxHp && g.p2.hp === g.p2.maxHp && g.p1.spGauge > 0 && g.p2.spGauge > 0 && hasClash,
    `p1Hp=${g.p1.hp}, p2Hp=${g.p2.hp}, clash=${hasClash}`
  );
  g.destroy();
}

// Test 5: 4タイプ別パッシブ特性（WEIGHT最大HP115 / SPEED最速発生 / ROLL SP+30% / POWER高火力）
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
    '4タイプ別パッシブ：WEIGHT最大HP115 / SPEED最速発生＆硬直短縮 / ROLL SP+30%',
    gWgt.p2.maxHp === 115 && gPow.p1.maxHp === 100 &&
    tSpd.startupMs < tPow.startupMs &&
    tSpd.recoveryMs < tPow.recoveryMs &&
    tGuardWgt.activeMs > tGuardSpd.activeMs &&
    gRoll.p1.spGauge > gPow.p1.spGauge + 4,
    `wgtHp=${gWgt.p2.maxHp}, spdSt=${tSpd.startupMs}<${tPow.startupMs}, rollSp=${gRoll.p1.spGauge.toFixed(1)}>${gPow.p1.spGauge.toFixed(1)}`
  );
  gPow.destroy(); gWgt.destroy(); gRoll.destroy();
}

// Test 6: 全4タイプ別 HP制 SP必殺技
{
  // 6a: POWER ギガインパクト正拳突き（36HP+）
  const { g: gp } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gp.p1.spGauge = 100;
  gp.triggerAction('p1', 'sp');
  advanceMs(gp, 520);
  gp.triggerAction('p2', 'guard');
  advanceMs(gp, 420);
  const powDealt = gp.p2.maxHp - gp.p2.hp;
  check(
    'POWER SP「ギガインパクト正拳突き」：ガード貫通＆34HP以上一撃',
    getRagdollSpProfile(gp.p1.fighter).key === 'power' && powDealt >= 34 && gp.p1.hp === gp.p1.maxHp,
    `powDealt=${powDealt}`
  );
  gp.destroy();

  // 6b: WEIGHT どすこいアースクエイク（＋6秒スーパーアーマー）
  const { g: gw } = createMatch('standard', { f1: F_WEIGHT(), f2: F_POWER() });
  gw.p1.spGauge = 100;
  gw.triggerAction('p1', 'sp');
  advanceMs(gw, 520);
  advanceMs(gw, 420);
  const wgtDealt = gw.p2.maxHp - gw.p2.hp;
  const armorActive = gw.p1.armorUntil > virtualNowMs + 3000;
  check(
    'WEIGHT SP「どすこいアースクエイク」：24HP以上命中＆6秒スーパーアーマー発動',
    wgtDealt >= 24 && armorActive,
    `wgtDealt=${wgtDealt}, armorActive=${armorActive}`
  );
  gw.destroy();

  // 6c: SPEED 音速メテオラッシュ（4連打＋SP25%還元）
  const { g: gs } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gs.p1.spGauge = 100;
  gs.triggerAction('p1', 'sp');
  advanceMs(gs, 520);
  advanceMs(gs, 860);
  const spdDealt = gs.p2.maxHp - gs.p2.hp;
  check(
    'SPEED SP「音速メテオラッシュ」：4連打30HP以上＆SP25%還元',
    spdDealt >= 30 && gs.p1.spGauge >= 24,
    `spdDealt=${spdDealt}, refund=${gs.p1.spGauge.toFixed(1)}`
  );
  gs.destroy();

  // 6d: ROLL 大回転サイクロン投げ（30HP以上叩きつけ）
  const { g: gr } = createMatch('standard', { f1: F_ROLL(), f2: F_POWER() });
  gr.p1.spGauge = 100;
  gr.triggerAction('p1', 'sp');
  advanceMs(gr, 520);
  advanceMs(gr, 1100);
  const rollDealt = gr.p2.maxHp - gr.p2.hp;
  check(
    'ROLL SP「大回転サイクロン投げ」：空中大回転叩きつけ30HP以上',
    rollDealt >= 30,
    `rollDealt=${rollDealt}`
  );
  gr.destroy();
}

// Test 7: HP0 KO決着＋100%確定フィニッシュズーム＋穴なし壁バウンド
{
  const { g } = createMatch('standard', { targetWins: 1, f1: F_POWER(), f2: F_SPEED() });
  g.p2.hp = 10;
  g.p2.displayHp = 10;
  g.triggerAction('p1', 'punch');
  advanceMs(g, 420);
  check(
    'HP0 K.O.決着：体力0到達で100%確実にフィニッシュズーム＆勝利判定が発火',
    g.p2.hp === 0 && g.p1Wins === 1 && g.finished && Boolean(g.finishZoom || g.koBanner),
    `p2Hp=${g.p2.hp}, p1Wins=${g.p1Wins}, finished=${g.finished}`
  );
  g.destroy();

  // 穴なし・地続きステージ：画面端まで吹っ飛んでも落下せず壁バウンド衝撃波でアリーナ内に留まる！
  const { g: gb } = createMatch('narrow', { f1: F_POWER(), f2: F_SPEED() });
  gb.p2.x = gb.arena.right - 20;
  gb.p2.vx = 28;
  advanceMs(gb, 120);
  const bounced = gb.wallImpacts.length > 0;
  check(
    '穴なし地続き＆壁バウンド：画面端へ強打しても落下せず壁バウンド（文字なし衝撃波）でアリーナ内に留まる',
    gb.p2.x >= gb.arena.left && gb.p2.x <= gb.arena.right && bounced && gb.popups.length === 0 && gb.p1Wins === 0,
    `p2X=${gb.p2.x.toFixed(1)}, bounced=${bounced}, popups=${gb.popups.length}, bounds=[${gb.arena.left},${gb.arena.right}]`
  );
  gb.destroy();
}

// Test 8: 全3ステージ描画＆CPU対戦シミュレーションでNaNゼロ
{
  let nanFound = false;
  let drawOk = true;
  for (const stage of ['standard', 'ice', 'narrow']) {
    const { g: m } = createMatch(stage, { isLocal2P: false, targetWins: 1, f1: F_ROLL(), f2: F_WEIGHT() });
    for (const [vw, vh] of [[1280, 840], [844, 390]]) {
      m.canvas.clientWidth = vw;
      m.canvas.clientHeight = vh;
      try { m.render(virtualNowMs); } catch (err) { drawOk = false; console.error(err); }
    }
    for (let i = 0; i < 180; i++) {
      if (i % 35 === 0) m.actionPunch();
      if (i % 55 === 20) m.actionKick();
      if (i % 70 === 40) m.actionGuard();
      advanceMs(m, 1000 / 60);
      if (!Number.isFinite(m.p1.x) || !Number.isFinite(m.p1.hp) || !Number.isFinite(m.p2.x) || !Number.isFinite(m.p2.hp)) {
        nanFound = true;
        break;
      }
    }
    m.destroy();
  }
  check(
    '全3ステージ（標準アリーナ/氷/狭小ケージ）CPU対戦＆PC/スマホ横画面描画でNaNゼロ',
    !nanFound && drawOk,
    `nanFound=${nanFound}, drawOk=${drawOk}`
  );
}

// Test 9: プレイヤー画像・実況音声OFF・技ポーズAPI・透過丸ボタン配置検証
{
  const fakeProfile = { complete: true, naturalWidth: 256, width: 256, height: 256 };
  const fakeFighterImg = { complete: true, naturalWidth: 512, width: 512, height: 512 };
  const f = makeFighter('custom1', '技持ちキャラ');
  f.img = fakeFighterImg;
  f.actionImgs.kick = fakeFighterImg;

  const avWithProfile = resolvePlayerAvatar(fakeProfile, f, false);
  const avWithoutProfile = resolvePlayerAvatar(null, f, false);
  check(
    'プレイヤー画像フォールバック＋実況音声OFF＋技ポーズAPI確認',
    avWithProfile.isProfile && avWithProfile.img === fakeProfile &&
    !avWithoutProfile.isProfile && avWithoutProfile.img === fakeFighterImg &&
    COMMENTARY_VOICE_ENABLED === false &&
    ACTION_POSE_KEYS.join(',') === 'punch,kick,guard' &&
    getFighterActionDrawable(f, 'kick') === fakeFighterImg &&
    getFighterActionDrawable(f, 'punch') === null
  );

  const defL = getDefaultRagdollLayout();
  const clamped = sanitizeRagdollLayout({
    scale: 9.9,
    opacity: 0.05,
    buttons: { punch: { x: 999, y: -50 }, kick: { x: -10, y: 120 } }
  });
  check(
    '透過丸ボタン配置カスタム：極端値の安全クランプ＆3プリセット存在',
    Object.keys(RAGDOLL_LAYOUT_PRESETS).length === 3 &&
    defL.buttons.guard.x < 30 && defL.buttons.punch.x > 60 &&
    clamped.scale === 1.35 && clamped.opacity === 0.35 &&
    clamped.buttons.punch.x === 93 && clamped.buttons.punch.y === 20 &&
    clamped.buttons.kick.x === 7 && clamped.buttons.kick.y === 88,
    JSON.stringify(clamped)
  );
}

// Test 10: 設定モーダル一時停止（setPaused）＆通常ヒット文字ポップ削減検証
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  g.triggerAction('p1', 'punch');
  advanceMs(g, 560);
  const normalHitPopups = g.popups.length;
  g.setPaused(true);
  const blockedWhilePaused = !g.triggerAction('p1', 'kick');
  const hpBeforePause = g.p2.hp;
  virtualNowMs += 5000;
  g.setPaused(false);
  const canActAfterResume = g.triggerAction('p1', 'guard');
  check(
    '一時停止＆文字削減：通常ヒット文字ゼロ／ポーズ中は操作ブロック＆再開後に正常復帰',
    normalHitPopups === 0 && blockedWhilePaused && g.p2.hp === hpBeforePause && canActAfterResume,
    `normalHitPopups=${normalHitPopups}, blocked=${blockedWhilePaused}, resumed=${canActAfterResume}`
  );
  g.destroy();
}

// Test 11: 案①〜③ 新仕様検証（勝てるボタン発光ヒント・殴り3連自動コンボ・長押しガード維持）
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  // 1) 勝てるボタン発光ヒント（蹴りタメ→殴る／殴りタメ→ガード／ガード中→蹴り）
  g.triggerAction('p2', 'kick');
  advanceMs(g, 40);
  const hintVsKick = g.getCounterHintAction(virtualNowMs);
  g.p2.action = null;
  g.triggerAction('p2', 'punch');
  advanceMs(g, 40);
  const hintVsPunch = g.getCounterHintAction(virtualNowMs);
  g.p2.action = null;
  g.triggerAction('p2', 'guard');
  advanceMs(g, 40);
  const hintVsGuard = g.getCounterHintAction(virtualNowMs);
  g.p2.action = null;
  g.p2.cooldownUntil = 0;

  // 2) 殴り3連自動コンボ（1段ジャブ→2段ストレート→3段〆アッパー大吹っ飛び！）
  g.triggerAction('p1', 'punch');
  advanceMs(g, 360);
  const stepAfter1 = g.p1.punchComboStep;
  g.triggerAction('p1', 'punch');
  advanceMs(g, 340);
  const stepAfter2 = g.p1.punchComboStep;
  g.triggerAction('p1', 'punch');
  advanceMs(g, 360);
  const stepAfter3 = g.p1.punchComboStep;
  const comboTotalDmg = g.p2.maxHp - g.p2.hp;

  // 3) ガード長押し維持（1.2秒まで維持＆離すと解除）
  const { g: gg } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gg.actionGuardHold(true);
  advanceMs(gg, 900);
  const stillHoldingAt900 = Boolean(gg.p1.action && gg.p1.action.kind === 'guard' && gg.getActionPhase(gg.p1, virtualNowMs).phase === 'active');
  gg.actionGuardHold(false);
  advanceMs(gg, 250);
  const endedAfterRelease = !gg.p1.action;

  check(
    '新格ゲー手軽化システム：勝てるボタンヒント・殴り3連自動コンボ・長押しガード維持',
    hintVsKick === 'punch' && hintVsPunch === 'guard' && hintVsGuard === 'kick' &&
    stepAfter1 === 1 && stepAfter2 === 2 && stepAfter3 === 0 && comboTotalDmg >= 28 &&
    stillHoldingAt900 && endedAfterRelease,
    `hints=[${hintVsKick},${hintVsPunch},${hintVsGuard}], combo=[${stepAfter1},${stepAfter2},${stepAfter3}], dmg=${comboTotalDmg}, hold=${stillHoldingAt900}, rel=${endedAfterRelease}`
  );
  g.destroy();
  gg.destroy();
}

// Test 12: 弱長押しアッパー・強長押し投げ・ガード完全0ダメ受けきり＆アッパーのジャストカウンター
{
  // 1) 通常長押しガード（ジャスト超過後）はパンチ・アッパーを完全0ダメージで受けきる（カウンター非発火）
  const { g: gn } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gn.actionGuardHold(true);
  advanceMs(gn, 620); // ジャストウィンドウ(480ms)超過後の通常ガード
  gn.triggerAction('p2', 'punch');
  advanceMs(gn, 340);
  const hpAfterNormalPunchBlock = gn.p1.hp;
  const foeHpNoCounter = gn.p2.hp;
  gn.destroy();

  // 2) ジャストガードでアッパーを受けるとCOUNTER!!反撃発動
  const { g: gj } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gj.actionGuardHold(true);
  advanceMs(gj, 40);
  gj.triggerAction('p2', 'upper');
  advanceMs(gj, 400);
  const justCounteredUpper = gj.p1.hp === gj.p1.maxHp && gj.p2.hp < gj.p2.maxHp && gj.popups.some((p) => String(p.text).includes('COUNTER'));
  gj.destroy();

  // 3) 弱長押しアッパー：高く打ち上げ＆ダメージ
  const { g: gu } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gu.actionUpper();
  advanceMs(gu, 320);
  const upperLaunched = gu.p2.hp < gu.p2.maxHp && !gu.p2.grounded && gu.p2.vy < -5;
  gu.destroy();

  // 4) 強長押し投げ：ガード中の相手を完全貫通して叩きつけ20HP+
  const { g: gt } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gt.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  advanceMs(gt, 50);
  gt.actionThrow();
  advanceMs(gt, 780);
  const throwDealt = gt.p2.maxHp - gt.p2.hp;
  const throwPop = gt.popups.some((p) => String(p.text).includes('THROW'));
  gt.destroy();

  check(
    'v11.3 4技＆ガード完全仕様：通常ガード0ダメ／アッパージャスト反撃／アッパー打ち上げ／投げガード貫通',
    hpAfterNormalPunchBlock === 100 && foeHpNoCounter === 100 &&
    justCounteredUpper && upperLaunched && throwDealt >= 20 && throwPop,
    `normBlkHp=${hpAfterNormalPunchBlock}, foeHp=${foeHpNoCounter}, justUpper=${justCounteredUpper}, upperLaunch=${upperLaunched}, throwDmg=${throwDealt}, throwPop=${throwPop}`
  );
}

console.log(`\n結果: ${passCount} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
