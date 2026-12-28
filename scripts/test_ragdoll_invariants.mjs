/**
 * ぼこすかタイマンバトル（GAME 03 v11.0 本格HP制・穴なし地続き・ビッグキャラ2D格ゲー）自動回帰テスト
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
    g.stepDisplayHpAndKo?.(virtualNowMs, stepMs);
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

console.log('=== GAME 03 ぼこすかタイマンバトル v11.0（HP制・地続き格ゲー）自動回帰テスト ===');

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

// Test 2: 3すくみ② 強単押し（キック）2発命中でガード剥がし（1発目ヒビ0HP→2発目BREAK!!大ダメージ）
{
  const { g } = createMatch('standard');
  g.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  advanceMs(g, 40);
  // 1発目：シールドにヒビ（guardHp 2 -> 1、HPダメージ0）
  g.triggerAction('p1', 'kick');
  advanceMs(g, 920);
  const crackedAfter1 = g.p2.guardHp === 1 && g.p2.hp === g.p2.maxHp;
  // 2発目：ガード完全粉砕 BREAK!!（20HP以上大ダメージ）
  g.p1.x = g.p2.x - 190;
  g.triggerAction('p1', 'kick');
  advanceMs(g, 620);
  const hasBreak = g.popups.some((p) => String(p.text).includes('BREAK')) && g.shards.length > 0;
  const dealt = g.p2.maxHp - g.p2.hp;
  check(
    '3すくみ②：強単押しキック1発目でガードにヒビ(0HP)→2発目で完全破壊BREAK!!(16HP以上)',
    crackedAfter1 && dealt >= 16 && g.p1.hp === g.p1.maxHp && hasBreak,
    `crackedAfter1=${crackedAfter1}, dealt=${dealt}, break=${hasBreak}`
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
    '3すくみ③：ガードが殴りを完全防御→ジャストカウンター反撃（相手HP減少＆適度なSP獲得）',
    g.p1.hp === g.p1.maxHp && g.p2.hp < g.p2.maxHp && g.p1.spGauge >= 12 && g.p1.spGauge <= 22 && hasCounter,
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
    '4タイプ別パッシブ：WEIGHT最大HP118 / SPEED最速発生＆硬直短縮 / ROLL SP+28%',
    gWgt.p2.maxHp === 118 && gPow.p1.maxHp === 100 &&
    tSpd.startupMs < tPow.startupMs &&
    tSpd.recoveryMs < tPow.recoveryMs &&
    tGuardWgt.activeMs === tGuardSpd.activeMs &&
    gRoll.p1.spGauge > gPow.p1.spGauge + 4,
    `wgtHp=${gWgt.p2.maxHp}, spdSt=${tSpd.startupMs}<${tPow.startupMs}, rollSp=${gRoll.p1.spGauge.toFixed(1)}>${gPow.p1.spGauge.toFixed(1)}`
  );
  gPow.destroy(); gWgt.destroy(); gRoll.destroy();
}

// Test 6: 全4タイプ別 HP制 SP必殺技
{
  // 6a: POWER ギガインパクト正拳突き（36HP+・完全無敵で相手パンチにも潰されない！）
  const { g: gp } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gp.p1.spGauge = 100;
  gp.triggerAction('p1', 'sp');
  advanceMs(gp, 520);
  gp.triggerAction('p2', 'punch');
  advanceMs(gp, 420);
  const powDealt = gp.p2.maxHp - gp.p2.hp;
  check(
    'POWER SP「ギガインパクト正拳突き」：完全無敵＆28HP以上一撃（SP連射緩和後バランス）',
    getRagdollSpProfile(gp.p1.fighter).key === 'power' && powDealt >= 28 && powDealt <= 36 && gp.p1.hp === gp.p1.maxHp,
    `powDealt=${powDealt}, p1Hp=${gp.p1.hp}`
  );
  gp.destroy();

  // 6b: WEIGHT どすこいアースクエイク（＋4秒スーパーアーマー）
  const { g: gw } = createMatch('standard', { f1: F_WEIGHT(), f2: F_POWER() });
  gw.p1.spGauge = 100;
  gw.triggerAction('p1', 'sp');
  advanceMs(gw, 520);
  advanceMs(gw, 420);
  const wgtDealt = gw.p2.maxHp - gw.p2.hp;
  const armorActive = gw.p1.armorUntil > virtualNowMs + 2200;
  check(
    'WEIGHT SP「どすこいアースクエイク」：20HP以上命中＆4秒スーパーアーマー発動',
    wgtDealt >= 20 && armorActive,
    `wgtDealt=${wgtDealt}, armorActive=${armorActive}`
  );
  gw.destroy();

  // 6c: SPEED 音速メテオラッシュ（v14.7: 総威力23HP完全維持のままヒット数2倍＝8連打＋SP10%還元）
  const { g: gs } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gs.p1.spGauge = 100;
  gs.triggerAction('p1', 'sp');
  advanceMs(gs, 520);
  advanceMs(gs, 860);
  const spdDealt = gs.p2.maxHp - gs.p2.hp;
  const spdHits = gs.p1.comboCount;
  check(
    'SPEED SP「音速メテオラッシュ」：総威力23HP維持のまま2倍の8連打＆SP10%還元',
    spdDealt === 23 && spdHits === 8 && gs.p1.spGauge >= 9 && gs.p1.spGauge <= 16,
    `spdDealt=${spdDealt}, spdHits=${spdHits}, refund=${gs.p1.spGauge.toFixed(1)}`
  );
  gs.destroy();

  // 6d: ROLL 大回転サイクロン投げ（24HP以上叩きつけ）
  const { g: gr } = createMatch('standard', { f1: F_ROLL(), f2: F_POWER() });
  gr.p1.spGauge = 100;
  gr.triggerAction('p1', 'sp');
  advanceMs(gr, 520);
  advanceMs(gr, 1100);
  const rollDealt = gr.p2.maxHp - gr.p2.hp;
  check(
    'ROLL SP「大回転サイクロン投げ」：空中大回転叩きつけ24HP以上',
    rollDealt >= 24,
    `rollDealt=${rollDealt}`
  );
  gr.destroy();
}

// Test 7: HP0 KO決着＋100%確定フィニッシュズーム＋穴なし壁バウンド
{
  const { g } = createMatch('standard', { targetWins: 1, f1: F_POWER(), f2: F_SPEED() });
  g.p2.hp = 7;
  g.p2.displayHp = 7;
  g.triggerAction('p1', 'punch');
  advanceMs(g, 420);
  check(
    'HP0 K.O.決着：体力0到達で100%確実にフィニッシュズーム＆勝利判定が発火',
    g.p2.hp === 0 && g.p1Wins === 1 && g.finished && Boolean(g.finishZoom || g.koBanner),
    `p2Hp=${g.p2.hp}, p1Wins=${g.p1Wins}, finished=${g.finished}`
  );
  g.destroy();

  // 穴なし・地続きステージ：画面端まで吹っ飛んでも落下せず壁バウンド衝撃波でアリーナ内に留まる！
  const { g: gb } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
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

// Test 8: 全2ステージ描画＆CPU対戦シミュレーションでNaNゼロ
{
  let nanFound = false;
  let drawOk = true;
  for (const stage of ['standard', 'ice']) {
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
    '全2ステージ（標準アリーナ/氷）CPU対戦＆PC/スマホ横画面描画でNaNゼロ',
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
  f.actionImgs.sp = fakeFighterImg;

  const avWithProfile = resolvePlayerAvatar(fakeProfile, f, false);
  const avWithoutProfile = resolvePlayerAvatar(null, f, false);
  check(
    'プレイヤー画像フォールバック＋実況音声OFF＋技ポーズAPI確認（全6枠）',
    avWithProfile.isProfile && avWithProfile.img === fakeProfile &&
    !avWithoutProfile.isProfile && avWithoutProfile.img === fakeFighterImg &&
    COMMENTARY_VOICE_ENABLED === false &&
    ACTION_POSE_KEYS.join(',') === 'punch,kick,guard,upper,throw,sp' &&
    getFighterActionDrawable(f, 'kick') === fakeFighterImg &&
    getFighterActionDrawable(f, 'sp') === fakeFighterImg &&
    getFighterActionDrawable(f, 'punch') === null &&
    getFighterActionDrawable(f, 'upper') === null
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
  advanceMs(g, 640);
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

  // 2) ジャストガード(220ms)でアッパーを受けるとCOUNTER!!反撃発動
  const { g: gj } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gj.triggerAction('p2', 'upper');
  advanceMs(gj, 60);
  gj.actionGuardHold(true);
  advanceMs(gj, 340);
  const justCounteredUpper = gj.p1.hp === gj.p1.maxHp && gj.p2.hp < gj.p2.maxHp && gj.popups.some((p) => String(p.text).includes('COUNTER'));
  gj.destroy();

  // 3) 弱長押しアッパー：キャラも一緒に高く跳び上がりつつ相手を打ち上げ＆ダメージ
  const { g: gu } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gu.actionUpper();
  advanceMs(gu, 260);
  const upperLaunched = gu.p2.hp < gu.p2.maxHp && !gu.p2.grounded && gu.p2.vy < -5 && !gu.p1.grounded;
  gu.destroy();

  // 4) 強長押し投げ：ガード中の相手を完全貫通して叩きつけ
  const { g: gt } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gt.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  advanceMs(gt, 50);
  gt.actionThrow();
  advanceMs(gt, 980);
  const throwDealt = gt.p2.maxHp - gt.p2.hp;
  const throwPop = gt.popups.some((p) => String(p.text).includes('THROW'));
  gt.destroy();

  check(
    'v11.3/11.4 4技＆ガード基本仕様：通常ガード0ダメ／アッパージャスト反撃／跳びアッパー打ち上げ／投げガード貫通',
    hpAfterNormalPunchBlock === 100 && foeHpNoCounter === 100 &&
    justCounteredUpper && upperLaunched && throwDealt >= 14 && throwPop,
    `normBlkHp=${hpAfterNormalPunchBlock}, foeHp=${foeHpNoCounter}, justUpper=${justCounteredUpper}, upperLaunch=${upperLaunched}, throwDmg=${throwDealt}, throwPop=${throwPop}`
  );
}

// Test 13: v11.4 ガード完全持続・自然回復・無防備タメ＆離し発動・狭幅ステージ
{
  // 1) ガード完全持続（3.5秒押し続けても解除されない）＋ヒビ割れ後に2.4秒で自然回復（1.2秒ではまだ未回復！）
  const { g: gGuard } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gGuard.actionGuardHold(true);
  advanceMs(gGuard, 3500);
  const infiniteHoldOk = Boolean(gGuard.p1.action && gGuard.p1.action.kind === 'guard' && gGuard.getActionPhase(gGuard.p1, virtualNowMs).phase === 'active');
  gGuard.triggerAction('p2', 'kick');
  advanceMs(gGuard, 610);
  const crackedHp = gGuard.p1.guardHp;
  gGuard.actionGuardHold(false);
  advanceMs(gGuard, 1100);
  const stillCrackedMidway = gGuard.p1.guardHp === 1;
  advanceMs(gGuard, 1450);
  const regenHp = gGuard.p1.guardHp;
  gGuard.destroy();

  // 2) 長押しタメ中は無限ホールド可＆無防備（攻撃されると即潰されてCOUNTER!!）、離した瞬間に技発動！
  const { g: gCh } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gCh.actionChargeStart('upper');
  advanceMs(gCh, 1800);
  const stillChargingAt1800 = Boolean(gCh.p1.chargingMove && gCh.p1.chargingMove.kind === 'upper');
  const counterHintWhileCharging = gCh.p1.chargingMove !== null;
  gCh.triggerAction('p2', 'punch');
  advanceMs(gCh, 320);
  const punishedWhileCharging = gCh.p1.chargingMove === null && gCh.p1.hp < gCh.p1.maxHp && gCh.popups.some((p) => String(p.text).includes('COUNTER'));
  gCh.destroy();

  // 3) ボタンを離した瞬間にアッパー発動
  const { g: gRel } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gRel.actionChargeStart('upper');
  advanceMs(gRel, 450);
  const noMoveBeforeRelease = gRel.p1.action === null;
  gRel.actionChargeRelease('upper');
  const firedOnRelease = Boolean(gRel.p1.action && gRel.p1.action.kind === 'upper');
  const stdWidth = gRel.arena.right - gRel.arena.left;
  gRel.destroy();

  const { g: gNar } = createMatch('narrow');
  const narFallbackToStd = gNar.stageMode === 'standard' && (gNar.arena.right - gNar.arena.left) === 570;
  gNar.destroy();

  check(
    'v11.4/v12.26 新ガード＆タメ離し＆狭幅化：ガード完全持続＋2.4秒自然回復＋無防備タメ潰し＋離し発動＋狭小ケージ廃止',
    infiniteHoldOk && crackedHp === 1 && stillCrackedMidway && regenHp === 2 &&
    stillChargingAt1800 && counterHintWhileCharging && punishedWhileCharging &&
    noMoveBeforeRelease && firedOnRelease &&
    stdWidth === 570 && narFallbackToStd,
    `infHold=${infiniteHoldOk}, crack=${crackedHp}, midCrk=${stillCrackedMidway}, regen=${regenHp}, ch1800=${stillChargingAt1800}, punish=${punishedWhileCharging}, rel=${firedOnRelease}, stdW=${stdWidth}, narFallback=${narFallbackToStd}`
  );
}

// Test 14: v11.4 跳びアッパー駆け引き（投げ回避＋命中時空中キック追撃＋空振り時着地まで無防備）＆180ms先行入力バッファ
{
  // 1) 跳びアッパー上昇中は相手の投げをスカせる（投げ予備動作500msを見て跳びアッパーで回避！）
  const { g: gEv } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gEv.p2.x = gEv.p1.x + 190;
  gEv.triggerAction('p2', 'throw');
  advanceMs(gEv, 260);
  gEv.actionUpper();
  advanceMs(gEv, 320);
  const evadedThrow = gEv.activeThrow === null;
  gEv.destroy();

  // 2) 跳びアッパー命中後は空中でキック追撃（エリアルコンボ）可能！
  const { g: gAir } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gAir.actionUpper();
  advanceMs(gAir, 320);
  const hpAfterUpper = gAir.p2.hp;
  const airKickStarted = gAir.triggerAction('p1', 'kick') || Boolean(gAir.p1.bufferedInput?.kind === 'kick');
  advanceMs(gAir, 520);
  const airKickHit = gAir.p2.hp < hpAfterUpper;
  gAir.destroy();

  // 3) 跳びアッパー空振り時は着地まで空中無防備（ガード不可）
  const { g: gWh } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gWh.p1.x = 240;
  gWh.p2.x = 760;
  gWh.actionUpper();
  advanceMs(gWh, 260);
  const guardBlockedInAir = !gWh.canStartAction(gWh.p1, virtualNowMs, 'guard') && !gWh.p1.grounded;
  gWh.destroy();

  // 4) 180ms先行入力バッファ：硬直残り100msでの入力が自動で最速発動！
  const { g: gBuf } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gBuf.p1.x = 260;
  gBuf.p2.x = 740;
  gBuf.triggerAction('p1', 'punch');
  advanceMs(gBuf, 360); // recovery終盤
  gBuf.triggerAction('p1', 'kick'); // バッファに積まれる
  const bufferedOk = Boolean(gBuf.p1.bufferedInput && gBuf.p1.bufferedInput.kind === 'kick');
  advanceMs(gBuf, 220);
  const bufferConsumedIntoKick = Boolean(gBuf.p1.action && gBuf.p1.action.kind === 'kick');
  gBuf.destroy();

  check(
    'v11.4 跳びアッパー駆け引き＆180ms先行入力バッファ：投げ回避＋空中キック追撃＋空振り空中無防備＋先行入力消化',
    evadedThrow && airKickStarted && airKickHit && guardBlockedInAir && bufferedOk && bufferConsumedIntoKick,
    `evade=${evadedThrow}, airStart=${airKickStarted}, airHit=${airKickHit}, airVuln=${guardBlockedInAir}, buf=${bufferedOk}, fired=${bufferConsumedIntoKick}`
  );
}

// Test 15: v11.5 コンボ数表示・ピンチ逆転オーラ(RAGE SP1.35倍)・跳びアッパー着地狩りPUNISH!!
{
  // 1) コンボ数表示（跳びアッパー→空中キックで2 HITS! & AIR COMBOフラグ）
  const { g: gCb } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gCb.actionUpper();
  advanceMs(gCb, 320);
  gCb.triggerAction('p1', 'kick');
  advanceMs(gCb, 520);
  const airComboBannerOk = Boolean(gCb.comboBanner.p1 && gCb.comboBanner.p1.count >= 2 && gCb.comboBanner.p1.isAir);
  gCb.destroy();

  // 2) ピンチ逆転オーラ（HP25%以下でisInRage=true & SP獲得量1.35倍！）
  const { g: gRg } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gRg.p1.spGauge = 0;
  gRg.addSpGauge(gRg.p1, 20);
  const spHealthy = gRg.p1.spGauge;
  gRg.p1.hp = 20; // 20/100 = 20% <= 25%
  gRg.p1.spGauge = 0;
  const inRageOk = gRg.isInRage(gRg.p1);
  gRg.addSpGauge(gRg.p1, 20);
  const spRage = gRg.p1.spGauge;
  gRg.destroy();

  // 3) 跳びアッパー空振り後の着地狩りPUNISH!!（+15%ボーナス＆専用PUNISH!!ポップ）
  const { g: gPn } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gPn.p1.x = 240;
  gPn.p2.x = 740;
  gPn.triggerAction('p2', 'upper');
  advanceMs(gPn, 460); // p2の跳びアッパー判定がスカり、空中降下中（無防備！）
  const vulnFlagOk = gPn.p2.upperWhiffVulnerable === true;
  gPn.p1.x = gPn.p2.x - 190;
  gPn.triggerAction('p1', 'punch');
  advanceMs(gPn, 360);
  const punishPopOk = gPn.popups.some((p) => String(p.text).includes('PUNISH'));
  gPn.destroy();

  check(
    'v11.5 コンボ表示・ピンチ逆転RAGE(SP1.35倍)・アッパー着地狩りPUNISH!!',
    airComboBannerOk && inRageOk && spRage > spHealthy * 1.30 && vulnFlagOk && punishPopOk,
    `airCombo=${airComboBannerOk}, rage=${inRageOk}, sp=${spHealthy.toFixed(1)}->${spRage.toFixed(1)}, vuln=${vulnFlagOk}, punish=${punishPopOk}`
  );
}

// Test 16: v12.1 ストリートファイター風スローKO吹っ飛び ＆ 敗者HP・赤ゲージ完全0到達！
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED(), targetWins: 1 });
  g.p2.hp = 6;
  g.p2.displayHp = 48; // ダメージ残りの赤いバーがまだ残っている状態からKO！
  const startLoserX = g.p2.x;
  g.triggerAction('p1', 'punch');
  advanceMs(g, 320); // KO発動＋ヒットストップ(185ms)通過＋スロー吹っ飛び開始
  const koSeqActive = Boolean(g.koSequence && g.koSequence.loser === g.p2 && g.koSequence.winner === g.p1);
  const koBannerNamesOk = Boolean(g.koBanner && g.koBanner.winnerName && g.koBanner.loserName);
  advanceMs(g, 780); // スローモーション吹っ飛び進行＋赤ゲージ完全0到達を確認
  const hpZeroExact = g.p2.hp === 0 && g.p2.displayHp === 0;
  const loserFlewBack = Math.abs(g.p2.x - startLoserX) >= 20 || Math.abs(g.p2.angle) >= 0.35;
  g.destroy();

  check(
    'v12.1 スローモーションKO演出＆敗者識別＆HP赤バー完全0到達',
    koSeqActive && koBannerNamesOk && hpZeroExact && loserFlewBack,
    `koSeq=${koSeqActive}, banner=${koBannerNamesOk}, hp=${g.p2.hp}, displayHp=${g.p2.displayHp}, dx=${Math.abs(g.p2.x - startLoserX).toFixed(1)}, ang=${g.p2.angle.toFixed(2)}`
  );
}

// Test 17: v12.2 案A スト6式SPシステム（完全無敵・暗転時間停止・ガード読み合い＆確反PUNISH・暗転返しSP CLASH・RAGEクリティカルSP）
{
  // 1) 完全無敵＆暗転時間停止：相手が先にパンチ(発生125ms)を振っていた状態でSPを発動しても、暗転明けに絶対にキャンセルされない！
  const { g: gInv } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gInv.p1.spGauge = 100;
  gInv.triggerAction('p2', 'punch');
  advanceMs(gInv, 60); // 相手パンチ発生途中！
  gInv.triggerAction('p1', 'sp');
  advanceMs(gInv, 980);
  const spNeverCancelled = gInv.p1.hp === gInv.p1.maxHp && (gInv.p2.maxHp - gInv.p2.hp) >= 28;
  gInv.destroy();

  // 2) ガード読み合い＆非致死削り＆確定反撃PUNISH!!（HP1でも削りKOされない！）
  const { g: gBlk } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gBlk.p2.spGauge = 100;
  gBlk.p1.hp = 4; // 削り上限6でも1HP残って生き残る！
  gBlk.p1.displayHp = 4;
  gBlk.triggerAction('p2', 'sp');
  const guardHintDuringFreeze = gBlk.getCounterHintAction(virtualNowMs) === 'guard';
  gBlk.triggerAction('p1', 'guard', virtualNowMs, { hold: true }); // 暗転中に先行ガード入力！
  advanceMs(gBlk, 760);
  const survivedNonLethalChip = gBlk.p1.hp === 1 && !gBlk.finished;
  const spGuardPopOk = gBlk.popups.some((p) => String(p.text).includes('SP GUARD'));
  const punishWindowActive = virtualNowMs <= (gBlk.p2.spBlockedPunishUntil || 0);
  gBlk.actionGuardHold(false);
  gBlk.triggerAction('p1', 'punch');
  advanceMs(gBlk, 320);
  const punishHitOk = gBlk.p2.hp < gBlk.p2.maxHp && gBlk.popups.some((p) => String(p.text).includes('PUNISH'));
  gBlk.destroy();

  // 3) 暗転返し（相手SP暗転中に自分SP100%でSP押下 → SP CLASH!! 双方0ダメ＆SP22%還元！）
  const { g: gCl } = createMatch('standard', { f1: F_ROLL(), f2: F_POWER() });
  gCl.p1.spGauge = 100;
  gCl.p2.spGauge = 100;
  gCl.triggerAction('p2', 'sp');
  const spHintDuringFreeze = gCl.getCounterHintAction(virtualNowMs) === 'sp';
  advanceMs(gCl, 160);
  const counterSpAccepted = gCl.triggerAction('p1', 'sp');
  const splitCutinOk = Boolean(gCl.spCutin && gCl.spCutin.counterSp?.actor === gCl.p1);
  advanceMs(gCl, 620);
  const clashResolvedOk =
    gCl.p1.hp === gCl.p1.maxHp &&
    gCl.p2.hp === gCl.p2.maxHp &&
    gCl.p1.spGauge >= 10 &&
    gCl.p2.spGauge >= 10 &&
    gCl.popups.some((p) => String(p.text).includes('SP CLASH'));
  gCl.destroy();

  // 4) RAGE クリティカルSP（HP25%以下で+15%強化！）
  const { g: gNorm } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gNorm.p1.spGauge = 100;
  gNorm.triggerAction('p1', 'sp');
  advanceMs(gNorm, 960);
  const normalSpDmg = gNorm.p2.maxHp - gNorm.p2.hp;
  gNorm.destroy();

  const { g: gCrit } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gCrit.p1.hp = 20; // RAGE圏内(20%)
  gCrit.p1.spGauge = 100;
  gCrit.triggerAction('p1', 'sp');
  const critFlagOk = Boolean(gCrit.spCutin?.isCritical);
  advanceMs(gCrit, 960);
  const critSpDmg = gCrit.p2.maxHp - gCrit.p2.hp;
  gCrit.destroy();

  check(
    'v12.2 案A スト6式SP（完全無敵・暗転停止・SPガード＆確反PUNISH・暗転返しCLASH・RAGEクリティカルSP）',
    spNeverCancelled &&
    guardHintDuringFreeze && survivedNonLethalChip && spGuardPopOk && punishWindowActive && punishHitOk &&
    spHintDuringFreeze && counterSpAccepted && splitCutinOk && clashResolvedOk &&
    critFlagOk && critSpDmg >= normalSpDmg + 5,
    `inv=${spNeverCancelled}, blk=[hint:${guardHintDuringFreeze},hp1:${survivedNonLethalChip},pop:${spGuardPopOk},win:${punishWindowActive},pun:${punishHitOk}], clash=[hint:${spHintDuringFreeze},acc:${counterSpAccepted},split:${splitCutinOk},ok:${clashResolvedOk}], crit=[flag:${critFlagOk},${normalSpDmg}->${critSpDmg}]`
  );
}

// Test 18: v12.5/12.6/12.26 ガードひび割れ完全一定速の自然回復（2.4秒・ガード継続/硬直に一切阻害されない！）＆高跳躍アッパー→空中キック追撃
{
  // 1) キック1発でguardCracked=true → ガード継続＆被弾硬直中でも一切止まらず一定スピードで回復し2400msで完全回復！
  const { g: gg, events } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gg.actionGuardHold(true);
  advanceMs(gg, 40);
  gg.triggerAction('p2', 'kick');
  advanceMs(gg, 610); // キック命中直後(guardHp=1)
  gg.notifySpUI(virtualNowMs);
  const crackedAfterKick = gg.p1.guardHp === 1 && Boolean(events.spUpdates[events.spUpdates.length - 1]?.guardCracked);
  // ガード押しっぱなし＋強制スタンを付与しても回復が止まらず一定速度で進む（1100ms時点で約45〜60%、1200msではまだ回復完了していない！）
  gg.p1.stunUntil = virtualNowMs + 500;
  advanceMs(gg, 1100);
  gg.notifySpUI(virtualNowMs);
  const midRegen = events.spUpdates[events.spUpdates.length - 1];
  const midRegenOk = Boolean(midRegen?.guardCracked) && midRegen.guardRegenPct >= 38 && midRegen.guardRegenPct <= 68;
  advanceMs(gg, 1400);
  gg.notifySpUI(virtualNowMs);
  const afterRegen = events.spUpdates[events.spUpdates.length - 1];
  const recoveredOk = !afterRegen?.guardCracked && gg.p1.guardHp === 2;
  gg.destroy();

  // 2) 高跳躍アッパー：より高く飛ぶ(minY<=185)＋命中520ms後というゆったり入力でも空中キック追撃が余裕で繋がる！
  const { g: gu } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gu.actionUpper();
  let minY = gu.p1.y;
  for (let i = 0; i < 38; i++) {
    advanceMs(gu, 16.67);
    if (gu.p1.y < minY) minY = gu.p1.y;
  }
  const hpAfterUp = gu.p2.hp;
  const stillAirborneAt630 = !gu.p1.grounded;
  const kickHintInAir = gu.getCounterHintAction(virtualNowMs) === 'kick';
  const airKickFired = gu.triggerAction('p1', 'kick');
  advanceMs(gu, 380);
  const airComboConnected = gu.p2.hp < hpAfterUp && Boolean(gu.comboBanner.p1?.isAir);
  gu.destroy();

  check(
    'v12.5/12.6 ガードひび割れ完全一定速回復＆高跳躍アッパー空中キック追撃',
    crackedAfterKick && midRegenOk && recoveredOk &&
    minY <= 185 && stillAirborneAt630 && kickHintInAir && airKickFired && airComboConnected,
    `guard=[crk:${crackedAfterKick},mid:${midRegen?.guardRegenPct}%,rec:${recoveredOk}], upper=[minY:${minY.toFixed(0)},air:${stillAirborneAt630},hint:${kickHintInAir},fired:${airKickFired},hit:${airComboConnected},hp:${hpAfterUp}->${gu.p2.hp},cb:${JSON.stringify(gu.comboBanner.p1)},dist:${Math.abs(gu.p2.x - gu.p1.x).toFixed(0)}]`
  );
}

// Test 19: v12.8 相手SP暗転終了後の割り込み手遅れSP押下で「SP無駄消費＆不発」にならない＋同時SPは必ずSP CLASH!!
{
  // 1) CPUがSP発動→暗転580ms終了→CPUがSP発生(75ms)に入った直後に1PがSP押下→1PのSPゲージは100のまま温存される！
  const { g: gs } = createMatch('standard', { f1: F_POWER(), f2: F_POWER() });
  gs.p1.spGauge = 100;
  gs.p2.spGauge = 100;
  gs.triggerAction('p2', 'sp');
  advanceMs(gs, 610); // 暗転(580ms)終了直後：p2.action.kind === 'sp' (startup中)
  const p2SpInStartup = gs.p2.action?.kind === 'sp' && !gs.p2.action.hitResolved;
  const lateSpAttempt = gs.triggerAction('p1', 'sp');
  const p1GaugePreserved = gs.p1.spGauge === 100 && !gs.spCutin && !gs.p1.bufferedInput;
  advanceMs(gs, 420); // p2のSP被弾完了後もp1のSPゲージは100のまま残る！
  const stillPreservedAfterHit = gs.p1.spGauge === 100;
  gs.destroy();

  // 2) 万が一両者が同時にSP発生/判定状態になった場合も、ゲージ消費済みSPを消さずに必ず SP CLASH!! で相殺！
  const { g: gc } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  const t0 = virtualNowMs;
  gc.p1.action = { kind: 'sp', startAt: t0 - 80, startupMs: 75, activeMs: 280, recoveryMs: 240, hitResolved: false };
  gc.p2.action = { kind: 'sp', startAt: t0 - 20, startupMs: 75, activeMs: 280, recoveryMs: 240, hitResolved: false };
  const hp1Before = gc.p1.hp;
  const hp2Before = gc.p2.hp;
  gc.resolveCombatStep(t0);
  const clashedSafely = gc.p1.hp === hp1Before && gc.p2.hp === hp2Before && gc.popups.some((p) => p.text === 'SP CLASH!!');
  gc.destroy();

  check(
    'v12.8 相手SP割り込み時間外のSP無駄消費ゼロ＆同時SP発生時の確実SP CLASH!!',
    p2SpInStartup && !lateSpAttempt && p1GaugePreserved && stillPreservedAfterHit && clashedSafely,
    `inStartup=${p2SpInStartup}, lateFired=${lateSpAttempt}, preserved=${p1GaugePreserved}/${stillPreservedAfterHit}, clash=${clashedSafely}`
  );
}

// Test 20 (v12.25/v12.26): PixiJS v8統合安全フォールバック・getRenderCanvas・PC/スマホ完全中央対称HUD＆destroy解放
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  const hasRenderCanvas = g.getRenderCanvas() === g.canvas;
  const pcView = { cssW: 1280, cssH: 860, isCompact: false, hudTopY: 12, hudCardH: 74, rightSafePad: 38 };
  const mobView = { cssW: 844, cssH: 390, isCompact: true, hudTopY: 8, hudCardH: 58, rightSafePad: 12 };
  const pcHud = g.computeHudLayout(pcView);
  const mobHud = g.computeHudLayout(mobView);
  const pcCentered = Math.abs(pcHud.centerX - pcView.cssW * 0.5) < 0.01 &&
    (pcHud.rightX + pcHud.sideW) <= (pcView.cssW - pcHud.rightSafePad) &&
    (pcHud.leftX + pcHud.sideW) < (pcHud.centerX - pcHud.centerBadgeW * 0.5);
  const mobCentered = Math.abs(mobHud.centerX - mobView.cssW * 0.5) < 0.01 &&
    mobHud.sideW >= 340 &&
    (mobHud.rightX + mobHud.sideW) <= (mobView.cssW - mobHud.rightSafePad) &&
    (mobHud.leftX + mobHud.sideW) < (mobHud.centerX - mobHud.centerBadgeW * 0.5);
  g.render(virtualNowMs);
  g.destroy();
  const cleanedUp = g.pixiHost === null && g.overlayCanvas === null;

  check(
    'v12.26 PixiJS v8安全フォールバック・PC/スマホ完全中央対称HUD（案1）＆destroy解放',
    hasRenderCanvas && pcCentered && mobCentered && cleanedUp,
    `canvas=${hasRenderCanvas}, pcCenter=${pcHud.centerX}/${pcView.cssW * 0.5}, mobCenter=${mobHud.centerX}/${mobView.cssW * 0.5}, mobSideW=${mobHud.sideW}, clean=${cleanedUp}`
  );
}

// Test 21 (v12.27): 地上キャンセル即ガード割り込み（パンチ・キック・タメ・クールダウン中から即ガード）＆ラウンド開始前ガード先行受付
{
  // 1) パンチ動作中（発生・判定中）・キック動作中・タメ中から即座にガードへ割り込み切替！
  const { g: gc } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gc.triggerAction('p1', 'punch');
  advanceMs(gc, 40); // パンチ動作中！
  const cancelFromPunch = gc.triggerAction('p1', 'guard', virtualNowMs, { hold: true }) && gc.p1.action?.kind === 'guard';
  gc.releaseGuard('p1', virtualNowMs);
  advanceMs(gc, 440);
  gc.triggerAction('p1', 'kick');
  advanceMs(gc, 50); // キック動作中！
  const wasKick = gc.p1.action?.kind === 'kick';
  const cancelFromKick = wasKick && gc.triggerAction('p1', 'guard', virtualNowMs, { hold: true }) && gc.p1.action?.kind === 'guard';
  gc.releaseGuard('p1', virtualNowMs);
  advanceMs(gc, 440);
  gc.actionChargeStart('upper');
  const cancelFromCharge = gc.triggerAction('p1', 'guard', virtualNowMs, { hold: false }) && gc.p1.action?.kind === 'guard' && gc.p1.chargingMove === null;
  // 被弾スタン中＆空中では割り込み不可を維持！
  gc.p1.action = null;
  gc.p1.stunUntil = virtualNowMs + 300;
  const blockedWhileStunned = !gc.canStartAction(gc.p1, virtualNowMs, 'guard');
  gc.p1.stunUntil = 0;
  gc.p1.grounded = false;
  const blockedWhileAirborne = !gc.canStartAction(gc.p1, virtualNowMs, 'guard');
  gc.destroy();

  // 2) ラウンド開始前（readyLocked中）にガード長押し → 解禁0フレーム目で即ガード発動し開幕パンチを0ダメで受けきる！
  const { g: gr } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gr.readyLocked = true;
  const preAccepted = gr.triggerAction('p1', 'guard', virtualNowMs, { hold: true });
  gr.unlockAfterGo();
  const guardUpFrame0 = gr.p1.action?.kind === 'guard' && gr.p1.action.held === true;
  gr.triggerAction('p2', 'punch', virtualNowMs);
  advanceMs(gr, 240);
  const blockedOpeningPunch = gr.p1.hp === gr.p1.maxHp;
  gr.destroy();

  // 3) 次ラウンド移行中（roundPauseUntil中）にガード長押し継続 → ラウンド開始0フレーム目で開幕SPも安全ガード！
  const { g: gn } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gn.triggerAction('p1', 'guard', virtualNowMs, { hold: true });
  gn.resetPositionsForNextRound();
  gn.p2.spGauge = 100;
  // roundPauseUntil終了直前まで待機して解禁フレームへ
  const waitMs = Math.max(0, gn.roundPauseUntil - virtualNowMs) + 20;
  advanceMs(gn, waitMs);
  const nextRoundGuardUp = gn.p1.action?.kind === 'guard';
  gn.destroy();

  check(
    'v12.27 地上キャンセル即ガード割り込み（殴り/蹴り/タメ→即ガード）＆ラウンド開始前ガード先行受付',
    cancelFromPunch && cancelFromKick && cancelFromCharge &&
    blockedWhileStunned && blockedWhileAirborne &&
    preAccepted && guardUpFrame0 && blockedOpeningPunch && nextRoundGuardUp,
    `punch=${cancelFromPunch}, kick=${cancelFromKick}, charge=${cancelFromCharge}, stunBlk=${blockedWhileStunned}, airBlk=${blockedWhileAirborne}, pre=${preAccepted}, f0=${guardUpFrame0}, blkOpen=${blockedOpeningPunch}, nextRnd=${nextRoundGuardUp}`
  );
}

// Test 22 (nightly/2026-12-28): ポーズ中の punchComboUntil 維持 ＆ WEIGHT SPアッパー調整整合
{
  const { g: gp } = createMatch('standard', { f1: F_POWER(), f2: F_WEIGHT() });
  gp.triggerAction('p1', 'punch');
  advanceMs(gp, 340);
  const stepBeforePause = gp.p1.punchComboStep;
  const comboUntilBefore = gp.p1.punchComboUntil;
  gp.setPaused(true);
  virtualNowMs += 2000;
  gp.setPaused(false);
  const shiftedDelta = gp.p1.punchComboUntil - comboUntilBefore;
  const comboStillAlive = virtualNowMs <= gp.p1.punchComboUntil && gp.p1.punchComboStep === stepBeforePause && shiftedDelta >= 1950;
  gp.destroy();

  const { g: gw } = createMatch('standard', { f1: F_WEIGHT(), f2: F_POWER() });
  gw.p1.spGauge = 100;
  gw.triggerAction('p1', 'sp');
  advanceMs(gw, 520);
  advanceMs(gw, 420);
  const wgtDealt = gw.p2.maxHp - gw.p2.hp;
  const armorMsLeft = gw.p1.armorUntil - virtualNowMs;
  gw.destroy();

  check(
    'nightly/2026-12-28 ポーズ時punchComboUntilシフト維持 ＆ WEIGHT SP(20HP以上+4.6sアーマー)',
    comboStillAlive && wgtDealt >= 20 && armorMsLeft >= 3800,
    `comboAlive=${comboStillAlive}, shift=${shiftedDelta}ms, wgtDealt=${wgtDealt}, armorLeft=${Math.round(armorMsLeft)}ms`
  );
}

// Test 23: SPEED RAGE SP（isCriticalSp）で連打microDmgにも1.15倍が反映される
{
  const { g: gNorm } = createMatch('standard', { f1: F_SPEED(), f2: F_WEIGHT() });
  gNorm.p1.spGauge = 100;
  gNorm.triggerAction('p1', 'sp');
  advanceMs(gNorm, 520);
  advanceMs(gNorm, 860);
  const normDealt = gNorm.p2.maxHp - gNorm.p2.hp;
  gNorm.destroy();

  const { g: gRage } = createMatch('standard', { f1: F_SPEED(), f2: F_WEIGHT() });
  gRage.p1.hp = 15; // RAGE状態 (<=25%)
  gRage.p1.spGauge = 100;
  gRage.triggerAction('p1', 'sp');
  advanceMs(gRage, 520);
  advanceMs(gRage, 860);
  const rageDealt = gRage.p2.maxHp - gRage.p2.hp;
  gRage.destroy();

  check(
    'SPEED RAGE(isCriticalSp)で連打microDmg+〆の総火力が通常SPより明確に上昇',
    rageDealt >= normDealt + 4,
    `normDealt=${normDealt}, rageDealt=${rageDealt}`
  );
}

// Test 24: v13.2 ガード連打即時作動⇔解除（長押し⇒離し⇒単押し0ms）＆同一カテゴリ技相殺（弱同士／強同士とも双方0ダメCLASH!!）
{
  // 1) 長押し ⇒ 離し ⇒ 16ms後に単押し再ガード ⇒ 離し即解除 ⇒ 16ms後に再ガード（全連打0ms切替！）
  const { g: gGd } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gGd.actionGuardHold(true);
  const on1 = gGd.p1.action?.kind === 'guard';
  advanceMs(gGd, 450);
  gGd.actionGuardHold(false);
  const off1Instant = gGd.p1.action === null;
  advanceMs(gGd, 16);
  gGd.actionGuardHold(true);
  const on2Instant = gGd.p1.action?.kind === 'guard';
  advanceMs(gGd, 32);
  gGd.actionGuardHold(false);
  const off2Instant = gGd.p1.action === null;
  advanceMs(gGd, 16);
  gGd.actionGuardHold(true);
  const on3Instant = gGd.p1.action?.kind === 'guard';
  gGd.destroy();

  // 2) 弱カテゴリ異種（punch vs upper）が同時活性時に相殺CLASH!!（双方0ダメ）
  const { g: gWeak } = createMatch('standard', { f1: F_POWER(), f2: F_POWER() });
  const p1MaxW = gWeak.p1.hp;
  const p2MaxW = gWeak.p2.hp;
  gWeak.triggerAction('p2', 'upper');
  advanceMs(gWeak, 70);
  gWeak.triggerAction('p1', 'punch');
  advanceMs(gWeak, 260);
  const weakClashZeroDmg = gWeak.p1.hp === p1MaxW && gWeak.p2.hp === p2MaxW && gWeak.popups.some((p) => String(p.text).includes('CLASH'));
  gWeak.destroy();

  // 3) 強カテゴリ異種（kick vs throw）が同時活性時に相殺CLASH!!（双方0ダメ・1P優先バグなし！）
  const { g: gStr } = createMatch('standard', { f1: F_POWER(), f2: F_POWER() });
  const p1MaxS = gStr.p1.hp;
  const p2MaxS = gStr.p2.hp;
  gStr.triggerAction('p1', 'kick');
  advanceMs(gStr, 20); // キック520ms vs 投げ500ms を同時活性に合わせる
  gStr.triggerAction('p2', 'throw');
  advanceMs(gStr, 540);
  const strongClashZeroDmg = gStr.p1.hp === p1MaxS && gStr.p2.hp === p2MaxS && gStr.popups.some((p) => String(p.text).includes('CLASH'));
  gStr.destroy();

  check(
    'v13.2 ガード連打0ms即時切替（長押し⇒単押しOK）＆同カテゴリ技相殺（弱同士／強同士とも双方0ダメCLASH!!）',
    on1 && off1Instant && on2Instant && off2Instant && on3Instant && weakClashZeroDmg && strongClashZeroDmg,
    `guard=${on1}/${off1Instant}/${on2Instant}/${off2Instant}/${on3Instant}, weakClash=${weakClashZeroDmg}, strongClash=${strongClashZeroDmg}`
  );
}

// Test 25: v13.3 SP蓄積抑制（SP連射防止）＆各技威力引き下げ（長期戦バランス）検証
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  // 1) 通常パンチ＋キック＋投げを各1回当てても、まだSPは100%に届かず（連射不可）、相手HPも半分以上残る！
  g.triggerAction('p1', 'punch');
  advanceMs(g, 600);
  g.p1.x = g.p2.x - 190;
  g.triggerAction('p1', 'kick');
  advanceMs(g, 1050);
  g.p1.x = g.p2.x - 180;
  g.triggerAction('p1', 'throw');
  advanceMs(g, 1100);
  const p1SpAfter3 = g.p1.spGauge;
  const p2SpAfter3 = g.p2.spGauge;
  const p2HpLeft = g.p2.hp;
  // 2) POWER SPを1発被弾しても防御側のSP上昇は最大12%程度に抑えられる（即SP返し連射防止！）
  g.p1.spGauge = 100;
  const p2SpBeforeSp = g.p2.spGauge;
  g.p1.x = g.p2.x - 200;
  g.triggerAction('p1', 'sp');
  advanceMs(g, 1100);
  const p2SpGainFromSp = g.p2.spGauge - p2SpBeforeSp;
  g.destroy();

  check(
    'v13.3 SP蓄積抑制＆長期戦ダメージ調整：3技命中後SP<40%＆残HP>=50、SP被弾でSP返し連射されない',
    p1SpAfter3 > 10 && p1SpAfter3 < 40 && p2SpAfter3 < 35 && p2HpLeft >= 50 && p2SpGainFromSp <= 18,
    `p1Sp=${p1SpAfter3.toFixed(1)}, p2Sp=${p2SpAfter3.toFixed(1)}, p2Hp=${p2HpLeft}, spHitGain=${p2SpGainFromSp.toFixed(1)}`
  );
}

// Test 26: v13.4 回避案①（アッパー⇒空中強後の自動ハメ防止＋受身ガードTECH!即時回復＆着地即ガード）
{
  // 1) 自動ハメ防止：アッパー⇒空中キック後に1Pが着地即アッパー／パンチ連打しても、2Pは必ず無傷で着地＆ガード間に合う！
  let antiLoopOk = true;
  for (const follow of ['punch', 'upper']) {
    const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
    g.triggerAction('p1', 'upper');
    advanceMs(g, 320);
    g.triggerAction('p1', 'kick');
    advanceMs(g, 340);
    const hpAfterAirKick = g.p2.hp;
    const invulnArmed = g.p2.airComboInvulnUntil > virtualNowMs && g.p2.upperJuggledUntil === 0;
    let guardedBeforeFollow = false;
    for (let i = 0; i < 65; i++) {
      advanceMs(g, 16);
      if (g.canStartAction(g.p2, virtualNowMs, 'guard')) {
        g.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
        if (g.p2.hp === hpAfterAirKick) guardedBeforeFollow = true;
      }
      if (g.canStartAction(g.p1, virtualNowMs, follow)) {
        g.triggerAction('p1', follow, virtualNowMs);
      }
    }
    if (!invulnArmed || !guardedBeforeFollow || g.p2.hp < hpAfterAirKick) {
      antiLoopOk = false;
    }
    g.destroy();
  }

  // 2) 受身ガード（TECH!）：空中キック被弾直後に2Pがガードを押すとTECH!発動→即スタン解除＆最速着地ガード！
  const { g: gt } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gt.triggerAction('p1', 'upper');
  advanceMs(gt, 320);
  gt.triggerAction('p1', 'kick');
  advanceMs(gt, 260);
  const techWindowOpen = virtualNowMs <= gt.p2.airTechWindowUntil;
  const techTriggered = gt.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  const stunCleared = gt.p2.stunUntil === 0 && gt.popups.some((p) => String(p.text).includes('TECH'));
  advanceMs(gt, 260);
  const landedInGuard = gt.p2.grounded && gt.p2.action?.kind === 'guard';
  gt.destroy();

  check(
    'v13.4 回避案①：アッパー⇒空中強の無限ハメ完全防止（自動無敵）＆空中ガード受身TECH!で即スタン解除→着地即ガード',
    antiLoopOk && techWindowOpen && techTriggered && stunCleared && landedInGuard,
    `antiLoop=${antiLoopOk}, techWin=${techWindowOpen}, techTrig=${techTriggered}, stunClr=${stunCleared}, landGuard=${landedInGuard}`
  );
}

// Test 27: v13.5/v13.6 ガード動作・挙動の全4タイプ完全統一（反撃威力WEIGHT11・SP回収ROLLのタイプ個性は維持！）
{
  const typeFighters = [F_POWER(), F_WEIGHT(), F_SPEED(), F_ROLL()];
  const guardTimings = [];
  const counterDmgs = [];
  for (const tf of typeFighters) {
    const { g } = createMatch('standard', { f1: tf, f2: F_POWER() });
    guardTimings.push(JSON.stringify(g.getActionTimings(g.p1, 'guard')));
    g.triggerAction('p1', 'guard');
    advanceMs(g, 32);
    g.triggerAction('p2', 'punch');
    advanceMs(g, 360);
    counterDmgs.push(g.p2.maxHp - g.p2.hp);
    g.destroy();
  }
  const allTimingsEqual = guardTimings.every((s) => s === guardTimings[0]);
  const weightHigherCounter = counterDmgs[1] === 11 && counterDmgs[0] === 9 && counterDmgs[2] === 9 && counterDmgs[3] === 9;
  check(
    'v13.6 ガード動作・挙動の全4タイプ完全統一（発生/持続/ジャスト窓220ms/硬直一致＋WEIGHT反撃個性維持）',
    allTimingsEqual && weightHigherCounter,
    `timings=${new Set(guardTimings).size}種, counterDmgs=[${counterDmgs.join(',')}]`
  );
}

// Test 28: v13.6 スト6準拠4項目（弱3連確定コンボ・ジャスト220ms・アッパー空振り中SP不可・強キック14＞強投げ12）
{
  // 1) 弱1発目クリーンヒット時は相手がガード入力していても3連目まで確定で繋がる！
  let true3HitOk = true;
  for (const f1 of [F_POWER(), F_SPEED(), F_WEIGHT()]) {
    const { g } = createMatch('standard', { f1, f2: F_POWER() });
    g.triggerAction('p1', 'punch');
    let hits = 0;
    let lastHp = g.p2.hp;
    for (let i = 0; i < 85; i++) {
      advanceMs(g, 16);
      if (g.p2.hp < lastHp) { hits++; lastHp = g.p2.hp; }
      if (hits >= 1 && g.canStartAction(g.p2, virtualNowMs, 'guard')) {
        g.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
      }
      if (hits < 3 && g.canStartAction(g.p1, virtualNowMs, 'punch')) {
        g.triggerAction('p1', 'punch', virtualNowMs);
      }
    }
    if (hits < 3) true3HitOk = false;
    g.destroy();
  }

  // 2) ジャストガード受付220ms：180ms到達はCOUNTER!!、280ms到達は通常ガード（0ダメ防御のみ・反撃なし）
  const { g: gj1 } = createMatch('standard', { f1: F_POWER(), f2: F_POWER() });
  gj1.triggerAction('p1', 'guard', virtualNowMs, { hold: true });
  advanceMs(gj1, 30); // guard経過30ms + punch発生165ms = 195ms <= 220ms → ジャスト！
  gj1.triggerAction('p2', 'punch');
  advanceMs(gj1, 260);
  const justHitAt195 = gj1.p2.hp < gj1.p2.maxHp && gj1.popups.some((p) => String(p.text).includes('COUNTER'));
  gj1.destroy();

  const { g: gj2 } = createMatch('standard', { f1: F_POWER(), f2: F_POWER() });
  gj2.triggerAction('p1', 'guard', virtualNowMs, { hold: true });
  advanceMs(gj2, 160); // guard経過160ms + punch発生165ms = 325ms > 220ms → 通常ガード！
  gj2.triggerAction('p2', 'punch');
  advanceMs(gj2, 260);
  const normalBlockAt325 = gj2.p1.hp === gj2.p1.maxHp && gj2.p2.hp === gj2.p2.maxHp && !gj2.popups.some((p) => String(p.text).includes('COUNTER'));
  gj2.destroy();

  // 3) 跳びアッパー空振り降下中はSPゲージ100%でも発動不可！
  const { g: gWh } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gWh.p1.x = 240; gWh.p2.x = 760;
  gWh.p1.spGauge = 100;
  gWh.triggerAction('p1', 'upper');
  advanceMs(gWh, 420); // 空振り降下中（upperWhiffVulnerable=true）
  const spBlockedDuringWhiff = gWh.p1.upperWhiffVulnerable && !gWh.canStartAction(gWh.p1, virtualNowMs, 'sp');
  gWh.destroy();

  // 4) 強単押しキック(14) ＞ 強長押し投げ(12) の役割棲み分け！
  const { g: gK } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gK.triggerAction('p1', 'kick');
  advanceMs(gK, 700);
  const kickDmg = gK.p2.maxHp - gK.p2.hp;
  gK.destroy();

  const { g: gT } = createMatch('standard', { f1: F_SPEED(), f2: F_POWER() });
  gT.triggerAction('p1', 'throw');
  advanceMs(gT, 1050);
  const throwDmg = gT.p2.maxHp - gT.p2.hp;
  gT.destroy();

  check(
    'v13.6 スト6準拠4項目：弱3連確定コンボ＋ジャスト220ms＋アッパー空振り中SP不可＋強キック＞強投げ',
    true3HitOk && justHitAt195 && normalBlockAt325 && spBlockedDuringWhiff && kickDmg > throwDmg,
    `3hit=${true3HitOk}, just195=${justHitAt195}, norm325=${normalBlockAt325}, whiffNoSp=${spBlockedDuringWhiff}, kick=${kickDmg}>throw=${throwDmg}`
  );
}

// Test 29: v13.7 全ゲーム共通CPU難易度3段階（weak / normal / strong）の差別化検証
{
  const { g: gw } = createMatch('standard', { cpuDifficulty: 'weak' });
  const { g: gn } = createMatch('standard', { cpuDifficulty: 'normal' });
  const { g: gs } = createMatch('standard', { cpuDifficulty: 'strong' });
  const pw = gw.getCpuProfile();
  const pn = gn.getCpuProfile();
  const ps = gs.getCpuProfile();
  const ok =
    gw.cpuDifficulty === 'weak' && gn.cpuDifficulty === 'normal' && gs.cpuDifficulty === 'strong' &&
    pw.thinkBaseMs > pn.thinkBaseMs && pn.thinkBaseMs > ps.thinkBaseMs &&
    ps.reactKickRate > pn.reactKickRate && pn.reactKickRate > pw.reactKickRate &&
    ps.airTechRate > pn.airTechRate && pn.airTechRate > pw.airTechRate;
  gw.destroy(); gn.destroy(); gs.destroy();
  check(
    'v13.7 タイマンバトル CPU難易度3段階（weak / normal / strong）：思考速度・3すくみ反応・受身率の差別化',
    ok,
    `think=[${pw.thinkBaseMs},${pn.thinkBaseMs},${ps.thinkBaseMs}], react=[${pw.reactKickRate},${pn.reactKickRate},${ps.reactKickRate}]`
  );
}

// Test 30: v13.8 アッパー単発被弾でも受身ガードTECH!発動 ＋ ガブレ2.5秒ピヨリスタン ＋ CPUガード抑制＆アンチ投げハメ
{
  // 1) アッパー単発被弾（空中打ち上げ）直後にガードを押すと受身TECH!が発動し、スタン即解除＆最速着地ガード！
  const { g: gu } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gu.triggerAction('p1', 'upper');
  advanceMs(gu, 240);
  const launchedAir = !gu.p2.grounded && virtualNowMs <= gu.p2.airTechWindowUntil;
  const techOk = gu.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  const stunCleared = gu.p2.stunUntil === 0 && gu.popups.some((p) => String(p.text).includes('TECH'));
  gu.destroy();

  // 2) ガードブレイク後は2.5秒間（2500ms）ピヨリスタン状態になり、攻撃・ガード・SP・受身すべて不可！
  const { g: gb } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  gb.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
  advanceMs(gb, 40);
  gb.triggerAction('p1', 'kick');
  advanceMs(gb, 1020);
  gb.p1.x = gb.p2.x - 190;
  gb.triggerAction('p1', 'kick');
  advanceMs(gb, 620);
  const dizzyDurationOk = (gb.p2.guardBreakStunUntil - virtualNowMs) >= 1800 && (gb.p2.stunUntil - virtualNowMs) >= 1800;
  gb.p2.spGauge = 100;
  const lockedDuringDizzy = !gb.canStartAction(gb.p2, virtualNowMs, 'guard') && !gb.canStartAction(gb.p2, virtualNowMs, 'punch') && !gb.canStartAction(gb.p2, virtualNowMs, 'sp');
  advanceMs(gb, 1200); // 命中後約1.3秒時点でもまだピヨリ行動不能！
  const stillLockedAt1700 = !gb.canStartAction(gb.p2, virtualNowMs, 'guard');
  advanceMs(gb, 1400); // 命中後2.5秒超過でスタン自然回復＆行動解禁！
  const recoveredAfter2500 = gb.canStartAction(gb.p2, virtualNowMs, 'punch') && (gb.p2.action?.kind === 'guard' || gb.canStartAction(gb.p2, virtualNowMs, 'guard'));
  gb.destroy();

  // 3) CPUガード過多抑制＆アンチ投げハメ（プレイヤーが投げタメ・投げ連打するとCPUがガードを解いてアッパー/パンチで迎撃！）
  const { g: gc } = createMatch('standard', { isLocal2P: false, cpuDifficulty: 'normal', f1: F_POWER(), f2: F_SPEED() });
  const pn = gc.getCpuProfile();
  const guardReduced = pn.neutralGuardRate <= 0.06 && pn.reactPunchRate <= 0.16 && pn.antiThrowRate >= 0.50;
  gc.cpuRecentFoeThrows = [virtualNowMs - 1200, virtualNowMs - 400];
  let counteredThrowCount = 0;
  for (let trial = 0; trial < 20; trial++) {
    gc.p2.action = null;
    gc.p2.stunUntil = 0;
    gc.p2.grounded = true;
    gc.p1.x = 400; gc.p2.x = 580;
    gc.p1.chargingMove = { kind: 'throw', startAt: virtualNowMs - 180 - trial };
    gc.aiLastReactedFoeActAt = 0;
    gc.aiNextThinkAt = virtualNowMs;
    gc.updateCpuAI(virtualNowMs);
    if (gc.p2.action && (gc.p2.action.kind === 'upper' || gc.p2.action.kind === 'punch')) {
      counteredThrowCount++;
    }
  }
  gc.destroy();

  check(
    'v13.8 アッパー単発受身TECH!＋ガブレ2.5秒ピヨリスタン＋CPUガード抑制＆アンチ投げハメ',
    launchedAir && techOk && stunCleared && dizzyDurationOk && lockedDuringDizzy && stillLockedAt1700 && recoveredAfter2500 && guardReduced && counteredThrowCount >= 12,
    `airTech=${launchedAir}/${techOk}/${stunCleared}, dizzy=${dizzyDurationOk}/${lockedDuringDizzy}/${stillLockedAt1700}/${recoveredAfter2500}, cpuAntiThrow=${guardReduced}/${counteredThrowCount}/20`
  );
}

// Test 31: v13.10 CPU永久ガードロック根絶（TECH!後も攻撃継続）＋強攻撃キック連打への自発ガード解除＆弱カウンター迎撃
{
  const origRand = Math.random;
  let s = 20261310;
  Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  try {
    // 1) CPUが空中受身(TECH!)を発動しても guardHeldInput が true にロックされず、着地後6秒間で普通に攻撃を繰り出すこと！
    const { g: gTech } = createMatch('standard', { isLocal2P: false, cpuDifficulty: 'strong', f1: F_POWER(), f2: F_SPEED() });
    gTech.triggerAction('p1', 'upper', virtualNowMs);
    gTech.aiNextThinkAt = virtualNowMs + 600;
    gTech.aiLastReactedFoeActAt = gTech.p1.action.startAt; // アッパーを確実にクリーンヒットさせる
    advanceMs(gTech, 240);
    // アッパー打ち上げ後、updateCpuAI 経由で確実にTECH!を発動させてから、着地後6秒間でガードロックせず攻撃を継続できることを検証
    let techSeen = false;
    let attacksAfterTech = 0;
    let heldLocked = false;
    let lastCpuActStart = 0;
    for (let i = 0; i < 420; i++) {
      if (!techSeen && gTech.p2.airTechArmedAt > 0 && virtualNowMs + 17 >= gTech.p2.airTechArmedAt + 220) {
        const prevR = Math.random;
        Math.random = () => 0.05; // 確実に updateCpuAI 内の TECH! 分岐を踏ませる
        advanceMs(gTech, 16);
        Math.random = prevR;
      } else {
        advanceMs(gTech, 16);
      }
      if (gTech.p2.guardHeldInput) heldLocked = true;
      if (!techSeen && gTech.popups.some((p) => String(p.text).includes('TECH'))) {
        techSeen = true;
      }
      if (techSeen && gTech.p2.action && gTech.p2.action.startAt !== lastCpuActStart) {
        lastCpuActStart = gTech.p2.action.startAt;
        if (['punch', 'upper', 'kick', 'throw', 'sp'].includes(gTech.p2.action.kind)) {
          attacksAfterTech++;
        }
      }
    }
    // 念のためCPUに明示的に guard(hold:true) を渡しても永久ロックされない二重防御も確認
    gTech.triggerAction('p2', 'guard', virtualNowMs, { hold: true });
    const doubleGuardSafe = !gTech.p2.guardHeldInput && !(gTech.p2.action?.held);
    gTech.destroy();

    // 2) ガード中に相手の強攻撃キックが来たらCPUが自発的にガードを解除して弱パンチで迎撃できること！
    const { g: gCan } = createMatch('standard', { isLocal2P: false, cpuDifficulty: 'strong', f1: F_POWER(), f2: F_SPEED() });
    gCan.triggerAction('p2', 'guard', virtualNowMs, { hold: false });
    gCan.cpuRecentFoeStrongs = [{ kind: 'kick', at: virtualNowMs - 1000 }, { kind: 'kick', at: virtualNowMs - 300 }];
    gCan.triggerAction('p1', 'kick', virtualNowMs);
    const prevRand2 = Math.random;
    Math.random = () => 0.1;
    advanceMs(gCan, 110);
    gCan.updateCpuAI(virtualNowMs);
    Math.random = prevRand2;
    const canceledGuardIntoPunch = gCan.p2.action?.kind === 'punch';
    gCan.destroy();

    // 3) 実戦12秒ループ：強攻撃キック連打プレイヤー vs ふつう／つよいCPU → CPUがガード一辺倒にならず弱パンチで迎撃し明確にダメージを返す！
    const spamResults = {};
    for (const diff of ['normal', 'strong']) {
      const { g } = createMatch('standard', { isLocal2P: false, cpuDifficulty: diff, f1: F_POWER(), f2: F_SPEED() });
      g.p1.maxHp = 400; g.p1.hp = 400; g.p1.displayHp = 400;
      g.p2.maxHp = 400; g.p2.hp = 400; g.p2.displayHp = 400;
      let cpuGuardCount = 0;
      let cpuAttackCount = 0;
      let lastActAt = 0;
      for (let i = 0; i < 750; i++) {
        advanceMs(g, 16);
        if (g.canStartAction(g.p1, virtualNowMs, 'kick')) {
          g.triggerAction('p1', 'kick', virtualNowMs);
        }
        g.updateCpuAI(virtualNowMs);
        if (g.p2.action && g.p2.action.startAt !== lastActAt) {
          lastActAt = g.p2.action.startAt;
          if (g.p2.action.kind === 'guard') cpuGuardCount++;
          else cpuAttackCount++;
        }
      }
      spamResults[diff] = {
        p1DmgTaken: 400 - g.p1.hp,
        p2DmgTaken: 400 - g.p2.hp,
        cpuAttackCount,
        cpuGuardCount
      };
      g.destroy();
    }
    const spamBalanced =
      spamResults.normal.cpuAttackCount >= 6 &&
      spamResults.normal.cpuGuardCount <= 2 &&
      spamResults.normal.p1DmgTaken >= 40 &&
      spamResults.strong.cpuAttackCount >= 10 &&
      spamResults.strong.cpuGuardCount <= 2 &&
      spamResults.strong.p1DmgTaken > spamResults.strong.p2DmgTaken;

    check(
      'v13.10 CPU永久ガードロック根絶（TECH!後も攻撃継続）＋ガード自発解除反撃＋強攻撃キック連打迎撃',
      !heldLocked && doubleGuardSafe && attacksAfterTech >= 3 && canceledGuardIntoPunch && spamBalanced,
      `heldLock=${heldLocked}, dblSafe=${doubleGuardSafe}, techSeen=${techSeen}, atkAfterTech=${attacksAfterTech}, cancelGuard=${canceledGuardIntoPunch}, spam=${JSON.stringify(spamResults)}`
    );
  } finally {
    Math.random = origRand;
  }
}

// Test 32: v13.12/v13.13 強キック予備動作案B(520ms)＋強投げ500ms＋溜め行動実行中の先行チャージ完全禁止（投げループ防止）
{
  const { g } = createMatch('standard', { f1: F_POWER(), f2: F_SPEED() });
  // 1) 発生時間確認：標準強キック=520ms、SPEED強キック=478ms、強投げ=500ms、空中キック=165ms
  const stdKick = g.getActionTimings(g.p1, 'kick').startupMs;
  const spdKick = g.getActionTimings(g.p2, 'kick').startupMs;
  const stdThrow = g.getActionTimings(g.p1, 'throw').startupMs;
  g.p1.grounded = false;
  const airKick = g.getActionTimings(g.p1, 'kick').startupMs;
  g.p1.grounded = true;
  const timingsOk = stdKick === 520 && spdKick >= 460 && spdKick <= 495 && stdThrow === 500 && airKick === 165;

  // 2) 投げ実行中（発生中・掴み叩きつけactiveThrow中・直後硬直中）は canChargeAction() === false & startCharge() === false！
  const okIdle = g.canChargeAction(virtualNowMs) && g.startCharge('p1', 'throw', virtualNowMs);
  const throwStarted = g.releaseCharge('p1', 'throw', virtualNowMs);
  const blockedDuringStartup = !g.canChargeAction(virtualNowMs) && !g.startCharge('p1', 'throw', virtualNowMs);
  advanceMs(g, 560); // 発生500ms後に activeThrow 叩きつけ演出中
  const blockedDuringActiveThrow = Boolean(g.activeThrow) && !g.canChargeAction(virtualNowMs) && !g.startCharge('p1', 'throw', virtualNowMs);
  advanceMs(g, 380); // 投げ叩きつけ完了直後の硬直余韻中（160ms内）
  const blockedDuringPostCooldown = !g.activeThrow && !g.canChargeAction(virtualNowMs) && !g.startCharge('p1', 'throw', virtualNowMs);
  advanceMs(g, 260); // 投げ行動完全終了後 → 再びチャージ解禁！
  const unlockedAfterThrowEnd = g.canChargeAction(virtualNowMs) && g.startCharge('p1', 'throw', virtualNowMs);
  g.cancelCharge('p1', virtualNowMs);

  // 3) 跳びアッパー実行中（跳躍・空中）も着地＆行動終了までチャージ不可！
  g.triggerAction('p1', 'upper', virtualNowMs);
  advanceMs(g, 240); // 跳び上がり空中中
  const blockedDuringUpperAir = !g.p1.grounded && !g.canChargeAction(virtualNowMs) && !g.startCharge('p1', 'upper', virtualNowMs);
  advanceMs(g, 1300); // 着地＆硬直完了後
  const unlockedAfterUpperEnd = g.p1.grounded && g.canChargeAction(virtualNowMs);
  g.destroy();

  check(
    'v13.12/v13.13 強キック案B(520ms)＋強投げ500ms＋溜め行動実行中の先行チャージ完全ブロック（投げ・アッパーループ防止）',
    timingsOk && okIdle && throwStarted && blockedDuringStartup && blockedDuringActiveThrow && blockedDuringPostCooldown && unlockedAfterThrowEnd && blockedDuringUpperAir && unlockedAfterUpperEnd,
    `timings=${stdKick}/${spdKick}/${stdThrow}/${airKick}, throwLock=${okIdle}/${throwStarted}/${blockedDuringStartup}/${blockedDuringActiveThrow}/${blockedDuringPostCooldown}/${unlockedAfterThrowEnd}, upperLock=${blockedDuringUpperAir}/${unlockedAfterUpperEnd}`
  );
}

console.log(`\n結果: ${passCount} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
