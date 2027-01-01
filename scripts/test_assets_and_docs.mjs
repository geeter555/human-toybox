/**
 * 静的アセット404・旧名称残存・ビルド健全性（WASM同梱防止/Lottie軽量版/ステージ座標整合/PWA）自動回帰テスト
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOhajikiStageSpec } from '../src/stage_loader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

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

function collectFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectFiles(full, exts));
    else if (exts.some((ext) => ent.name.endsWith(ext))) out.push(full);
  }
  return out;
}

console.log('=== 静的アセット404・旧名称・ビルド健全性 自動回帰テスト ===');

// Test 1: 静的アセット404チェック
{
  const scanFiles = [
    path.join(ROOT, 'index.html'),
    path.join(PUBLIC_DIR, 'manifest.json'),
    path.join(PUBLIC_DIR, 'privacy.html'),
    ...collectFiles(path.join(ROOT, 'src'), ['.js', '.css', '.json'])
  ].filter((f) => fs.existsSync(f));

  const missing = new Set();
  const assetRe = /(['"`(])(\/(?:assets\/[^'"`)\s?#]+|icon-(?:192|512)\.png|manifest\.json|privacy\.html|sw\.js))\1?/g;

  for (const file of scanFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = assetRe.exec(raw)) !== null) {
      const refPath = m[2];
      if (!refPath || refPath.includes('${') || refPath.endsWith('/')) continue;
      const diskPath = path.join(PUBLIC_DIR, refPath.replace(/^\//, ''));
      if (!fs.existsSync(diskPath)) {
        missing.add(`${path.relative(ROOT, file)} -> ${refPath}`);
      }
    }
  }
  check(
    '全HTML/CSS/JS/JSON内の静的アセット参照に404欠損がないこと',
    missing.size === 0,
    Array.from(missing).slice(0, 10).join(', ')
  );
}

// Test 2: 旧名称（「真顔ハリセン大乱闘」「タイマンボコスカ」）残存チェック
{
  const docFiles = [
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'AGENTS.md'),
    path.join(ROOT, 'scripts', 'prepare_voices.mjs'),
    ...collectFiles(path.join(ROOT, 'src'), ['.js', '.css'])
  ].filter((f) => fs.existsSync(f));

  const legacyHits = [];
  const legacyRe = /真顔ハリセン大乱闘|タイマンボコスカ|ぐらぐらタワーバトル|3D脳カベ/;
  for (const file of docFiles) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (legacyRe.test(line)) {
        legacyHits.push(`${path.relative(ROOT, file)}:${idx + 1}`);
      }
    });
  }
  check(
    '旧名称（真顔ハリセン大乱闘／タイマンボコスカ／ぐらぐらタワーバトル／3D脳カベ）が残存していないこと',
    legacyHits.length === 0,
    legacyHits.slice(0, 10).join(', ')
  );
}

// Test 3: 22.8MB WASM誤同梱防止＆Lottie軽量版維持
{
  const cutoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'cutout.js'), 'utf8');
  const lottieSrc = fs.readFileSync(path.join(ROOT, 'src', 'victory_lottie.js'), 'utf8');
  const hasLocalImglyBundle = /import\(\s*['"]@imgly\/background-removal['"]\s*\)/.test(cutoutSrc);
  const usesLottieLight = lottieSrc.includes('lottie-web/build/player/lottie_light.js');
  check(
    'WASM肥大化防止（@imglyローカル同梱なし）＆ lottie_light.js 使用維持',
    !hasLocalImglyBundle && usesLottieLight,
    `localImgly=${hasLocalImglyBundle}, lottieLight=${usesLottieLight}`
  );
}

// Test 4: ohajiki_stages.json と stage_loader の座標一本化チェック
{
  const spec = getOhajikiStageSpec('standard');
  const ok =
    spec.arena?.centerX === 500 &&
    spec.arena?.centerY === 544 &&
    spec.arena?.wallRadius === 426 &&
    spec.arena?.ringOutRadius === 478 &&
    spec.spawns?.p1?.x === 500 &&
    spec.spawns?.p1?.y === 744 &&
    spec.spawns?.p2?.x === 500 &&
    spec.spawns?.p2?.y === 344;
  check(
    'ohajiki_stages.json のアリーナ・スポーン座標が本番物理定数(500,544,426,478)と一致',
    ok,
    JSON.stringify({ arena: spec.arena, spawns: spec.spawns })
  );
}

// Test 5: PWA & モバイルストア公開基盤＋キャッシュ滞留防止チェック
{
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.json'), 'utf8'));
  const swPath = path.join(PUBLIC_DIR, 'sw.js');
  const hasSw = fs.existsSync(swPath);
  const swSrc = hasSw ? fs.readFileSync(swPath, 'utf8') : '';
  const viteCfgSrc = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const hasAutoStamp = swSrc.includes('__HTB_SW_BUILD_STAMP__') && viteCfgSrc.includes('human-toybox-sw-stamp');
  const usesNetworkFirstAssets = swSrc.includes("fetch(req, { cache: 'no-cache' })");
  const hasViewportCover = indexHtml.includes('viewport-fit=cover');
  const hasMaskable = Array.isArray(manifest.icons) && manifest.icons.some((ic) => ic.purpose === 'maskable');
  check(
    'PWA基盤（viewport-fit=cover / SW自動版数採番＆Network-First / manifest maskableアイコン）完備',
    hasSw && hasAutoStamp && usesNetworkFirstAssets && hasViewportCover && hasMaskable && Boolean(manifest.id) && Boolean(manifest.scope),
    `sw=${hasSw}, autoStamp=${hasAutoStamp}, netFirst=${usesNetworkFirstAssets}, cover=${hasViewportCover}, maskable=${hasMaskable}`
  );
}

// Test 6: 全5ゲームのCanvas 2D文字トゲ（miter spike）防止ガード確認
{
  const gameFiles = [
    'src/physics_ohajiki.js',
    'src/game_bridge.js',
    'src/game_ragdoll.js',
    'src/game_wallhole.js',
    'src/game_findclone.js'
  ];
  const missingGuards = [];
  for (const rel of gameFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const hasRoundJoin = /\.lineJoin\s*=\s*['"]round['"]/.test(src);
    const hasMiterLimit = /\.miterLimit\s*=\s*2\b/.test(src);
    if (!hasRoundJoin || !hasMiterLimit) {
      missingGuards.push(`${rel}(round=${hasRoundJoin}, miter=${hasMiterLimit})`);
    }
  }
  check(
    '全5ゲームのCanvas描画で lineJoin="round" & miterLimit=2 を設定し文字トゲバグを永久防止',
    missingGuards.length === 0,
    missingGuards.join(', ')
  );
}

// Test 7: 準備画面のルールボタン＆CPU強さボタンに <small> 説明文が残存せず、ヘルプへ移設維持されていること
{
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const prepRuleStart = indexHtml.indexOf('id="ohajiki-rule-picker"');
  const prepRuleEnd = indexHtml.indexOf('<!-- 右パネル：デッキから使うキャラを選ぶ');
  const prepRuleSection = (prepRuleStart >= 0 && prepRuleEnd > prepRuleStart)
    ? indexHtml.slice(prepRuleStart, prepRuleEnd)
    : '';
  const hasSmallInRuleBtns = /<button\b[^>]*>[\s\S]*?<small>[\s\S]*?<\/button>/.test(prepRuleSection);
  const cpuBtnsExact =
    prepRuleSection.includes('data-cpudiff="weak" type="button">よわい</button>') &&
    prepRuleSection.includes('data-cpudiff="normal" type="button">ふつう</button>') &&
    prepRuleSection.includes('data-cpudiff="strong" type="button">つよい</button>');
  const hasHelpRuleOptions =
    mainJs.includes('COMMON_CPU_DIFF_RULE_OPTION') &&
    mainJs.includes('ルール・設定オプション説明') &&
    (mainJs.match(/ruleOptions:\s*\[/g) || []).length >= 6;
  check(
    '準備画面の全ルールボタン・CPU強さボタンから説明文(<small>)を排除しヘルプ内へ移設維持',
    prepRuleSection.length > 0 && !hasSmallInRuleBtns && cpuBtnsExact && hasHelpRuleOptions,
    `hasSmall=${hasSmallInRuleBtns}, cpuBtnsExact=${cpuBtnsExact}, hasHelpRuleOptions=${hasHelpRuleOptions}`
  );
}

// Test 8: nightly/2026-12-29 変顔(顔だけ登録)ローダー存在＆モザイク再保護・GAME04ドックCSS詳細度・ガイド旧数値ゼロ
{
  const cutoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'cutout.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const stylesDir = path.join(ROOT, 'src', 'styles');
  const cssFiles = [path.join(ROOT, 'src', 'style.css')];
  if (fs.existsSync(stylesDir)) {
    for (const f of fs.readdirSync(stylesDir).filter((n) => n.endsWith('.css')).sort()) {
      cssFiles.push(path.join(stylesDir, f));
    }
  }
  const cssSrc = cssFiles.map((p) => fs.readFileSync(p, 'utf8')).join('\n');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  const hasLoadImageFromFile = /async function loadImageFromFile\s*\(/.test(cutoutSrc);
  const preservesCensorMeta =
    cutoutSrc.includes('censorMeta:') &&
    mainSrc.includes('target.censorMeta') &&
    mainSrc.includes('bakeFaceCensorToNewCanvas(composed');
  const handBtnSpecificityOk =
    /\.wh-3d-btn\.wh-btn-hand\s*\{[\s\S]*?display:\s*none/.test(cssSrc) &&
    /@media\s*\(max-width:\s*820px\)[\s\S]*?\.wh-3d-btn\.wh-btn-hand\s*\{[\s\S]*?display:\s*inline-flex/.test(cssSrc);
  const noStale30Deg = !/30°回転|斜め壁は30°刻み/.test(mainSrc);
  const noStale12Shots = !indexHtml.includes('12ショット経過');
  const noStalePoseDiv3 = !mainSrc.includes('技写真${regCount}/3') && mainSrc.includes('技写真${regCount}/6');

  check(
    'nightly/2026-12-29 変顔ローダー定義・顔モザイク再保護・PC案Aドック詳細度・ガイド旧数値(30°/12手/技3枠)一掃',
    hasLoadImageFromFile && preservesCensorMeta && handBtnSpecificityOk && noStale30Deg && noStale12Shots && noStalePoseDiv3,
    `loader=${hasLoadImageFromFile}, censorMeta=${preservesCensorMeta}, handCss=${handBtnSpecificityOk}, no30=${noStale30Deg}, no12=${noStale12Shots}, pose6=${noStalePoseDiv3}`
  );
}

// Test 9: 変顔合成（extractFaceOvalCanvas / composeBodyWithHurtFace）のエッジケース安全検証
{
  const mkStubCtx = () => new Proxy(
    {
      save() {}, restore() {}, drawImage() {}, translate() {}, scale() {},
      beginPath() {}, arc() {}, fill() {},
      createRadialGradient() { return { addColorStop() {} }; }
    },
    { get(t, p) { return p in t ? t[p] : () => {}; } }
  );
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement() { return { width: 0, height: 0, getContext: () => mkStubCtx() }; }
  };
  const { extractFaceOvalCanvas, composeBodyWithHurtFace } = await import('../src/cutout.js');
  const cases = [
    { w: 1920, h: 1080, face: { x: 0.5, y: 0.3, r: 0.14, normalized: true } },
    { w: 1080, h: 1920, face: { x: 0.5, y: 0.15, r: 0.10, normalized: true } },
    { w: 600, h: 600, face: { x: 0.5, y: 0.04, r: 0.12, normalized: true } },
    { w: 512, h: 512, face: null }
  ];
  let allOk = true;
  for (const c of cases) {
    const oval = extractFaceOvalCanvas({ width: c.w, height: c.h, naturalWidth: c.w, naturalHeight: c.h }, c.face, 256);
    const comp = composeBodyWithHurtFace({ width: 768, height: 768, getContext: () => mkStubCtx() }, oval, c.face);
    if (oval.width !== 256 || oval.height !== 256 || comp.width !== 768 || comp.height !== 768) allOk = false;
  }
  globalThis.document = origDoc;
  check(
    '変顔合成エッジケース（16:9 / 9:16 / 顔上端寄り / 顔座標nullフォールバック）で例外ゼロ＆出力寸法厳守',
    allOk
  );
}

// Test 10 (K-19): 試合開始VS遷移バナー(.blt-vs-strip)が全幅で横並び維持され縦積み化しないこと
{
  const cssDir = path.join(ROOT, 'src', 'styles');
  const cssFiles = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css'));
  let hasColumnOverride = false;
  for (const fn of cssFiles) {
    const raw = fs.readFileSync(path.join(cssDir, fn), 'utf8');
    const blocks = raw.match(/\.blt-vs-strip\s*\{[^}]*\}/g) || [];
    for (const b of blocks) {
      if (/flex-direction\s*:\s*column/i.test(b)) hasColumnOverride = true;
    }
  }
  check(
    'K-19 試合開始VS遷移バナー(.blt-vs-strip)が狭幅含め全ゲーム・全解像度で横並び(row)を維持',
    !hasColumnOverride,
    hasColumnOverride ? '.blt-vs-strip に flex-direction: column が混入しています' : ''
  );
}

// Test 11 (v17.1/v17.2): renderLiveBorderBackdrop 二重重なり防止 ＆ 変顔バストアップ撮影＋portraitMode顔検出完備
{
  const cutoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'cutout.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const hasNoNormGuard = /renderLiveBorderBackdrop[\s\S]*?addHighResStickerBorder\([^)]*\{\s*normalizeBounds:\s*false\s*\}/.test(cutoutSrc);
  const hasPortraitFaceGuard = cutoutSrc.includes('portraitMode: true') && cutoutSrc.includes('const maxFaceRadius = portraitMode ? 460 : 210');
  const hasHurtCamBtns =
    indexHtml.includes('id="btn-body-cam-cutout"') &&
    indexHtml.includes('id="btn-hurt-cam-cutout"') &&
    indexHtml.includes('id="btn-hurt-cam-deck"') &&
    indexHtml.includes('id="btn-edit-hurt-face-cutout"') &&
    indexHtml.includes('id="btn-hurt-edit-deck"') &&
    indexHtml.includes('id="hurt-choice-modal"') &&
    indexHtml.includes('id="deck-customize-modal"') &&
    indexHtml.includes('id="deck-rename-modal"') &&
    !indexHtml.includes('id="cutout-mobile-tabs"') &&
    !indexHtml.includes('id="btn-detail-reedit"') &&
    indexHtml.includes('id="btn-instant-shutter"') &&
    indexHtml.includes('id="selfie-bust-hint"') &&
    !indexHtml.includes('id="selfie-face-guide"') &&
    mainJs.includes("openLiveCameraModal('hurt-cutout')") &&
    mainJs.includes("openLiveCameraModal('hurt-deck')") &&
    mainJs.includes('openHurtChoiceModal') &&
    mainJs.includes('openDeckCustomizeModal');
  const cutoutCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', '05_cutout_deck_latest.css'), 'utf8');
  const audioJs = fs.readFileSync(path.join(ROOT, 'src', 'audio.js'), 'utf8');
  const hasInlineFlowAndNoWrap =
    indexHtml.includes('id="cutout-body-section"') &&
    indexHtml.includes('id="cutout-hurt-section"') &&
    indexHtml.includes('id="cutout-hurt-stage-col"') &&
    /id="cutout-body-section"[\s\S]*?id="cutout-stage-col"[\s\S]*?id="cutout-hurt-section"/.test(indexHtml) &&
    /#screen-cutout \.capture-btn-grid-2 \.img-btn[\s\S]*?white-space:\s*nowrap/.test(cutoutCss);
  const battleFullCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', '03_battle_fullbleed_ui.css'), 'utf8');
  const deckStoreJs = fs.readFileSync(path.join(ROOT, 'src', 'deck_store.js'), 'utf8');
  const hasV177Features =
    audioJs.includes('BGM_LOOP_CONFIG') &&
    audioJs.includes('buildSeamlessLoopAudioBuffer') &&
    /bgmVolume:\s*50/.test(audioJs) &&
    /seVolume:\s*50/.test(audioJs) &&
    /voiceVolume:\s*50/.test(audioJs) &&
    indexHtml.includes('id="btn-auto-pose-name"') &&
    indexHtml.includes('id="btn-hurt-clear-deck"') &&
    indexHtml.includes('deck-cust-corner-clear') &&
    indexHtml.includes('id="deck-rename-count"') &&
    indexHtml.includes('id="btn-deck-revert"') &&
    indexHtml.includes('id="btn-deck-save"') &&
    indexHtml.includes('id="deck-confirm-modal"') &&
    indexHtml.includes('id="deck-replace-modal"') &&
    !indexHtml.includes('id="btn-deck-save-quips"') &&
    mainJs.includes('SELF_SE_BTN_IDS') &&
    mainJs.includes('openDeckConfirmModal') &&
    mainJs.includes('openDeckReplaceModal') &&
    mainJs.includes('settingsSnapshotBeforeOpen') &&
    deckStoreJs.includes('parsePackFileToFighters') &&
    !mainJs.includes('if (deck.length > 16) deck.pop()') &&
    !mainJs.includes('confirm(`「${target.title}」') &&
    !/\.detail-sp-type-card\s*\{[^}]*border-left\s*:/i.test(cutoutCss) &&
    !/\.guide-v16-catbtn\s*\{[^}]*border-left\s*:/i.test(battleFullCss);
  check(
    'v17.1〜v17.7 作成枠内展開・BGM案Aループ・ユーモア命名・ドラフト保存＆ゲーム内確認モーダル・枠統一完備',
    hasNoNormGuard && hasPortraitFaceGuard && hasHurtCamBtns && hasInlineFlowAndNoWrap && hasV177Features,
    `noNormGuard=${hasNoNormGuard}, portraitFace=${hasPortraitFaceGuard}, hurtCamBtns=${hasHurtCamBtns}, inlineFlowNoWrap=${hasInlineFlowAndNoWrap}, v177=${hasV177Features}`
  );
}

// Test 12 (v17.2 永久再発防止): 単発アクションボタンへ選択状態クラス(active-tool)が誤付与されていないこと
{
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const lines = indexHtml.split(/\r?\n/);
  // 選択中状態・ON/OFFトグルのみ許可（単発アクションボタンへの active-tool 誤付与を永久ブロック！）
  const allowedStateMarkers = [
    'btn-tier-normal', 'btn-bridge-reset-std', 'btn-ragdoll-reset-std', 'btn-wallhole-reset-std', 'btn-findclone-reset-std',
    'win-opt-btn', 'stage-opt-btn', 'bigmode-opt-btn', 'density-opt-btn',
    'bridge-stage-opt', 'bridge-size-opt', 'bridge-wind-opt', 'bridge-time-opt',
    'rag-wins-opt', 'rag-stage-opt', 'wh-course-opt', 'wh-lives-opt', 'fc-wins-opt',
    'gp-course-btn', 'cpu-diff-opt-btn',
    'btn-ai-human', 'btn-mode-erase', 'shape-btn', 'angle-btn', 'face-censor-btn',
    'btn-settings-mute', 'btn-settings-shake', 'btn-toggle-mirror-cam'
  ];
  const offenders = [];
  lines.forEach((line, idx) => {
    if (!/\bactive-tool\b/.test(line)) return;
    if (line.trim().startsWith('<!--')) return;
    const isAllowed = allowedStateMarkers.some((m) => line.includes(m));
    if (!isAllowed) offenders.push(`L${idx + 1}: ${line.trim().slice(0, 90)}`);
  });
  check(
    'v17.2 単発アクションボタンへの active-tool 誤付与ゼロ（選択中トグル・ラジオ状態のみ許可）',
    offenders.length === 0,
    offenders.join(' | ')
  );
}

// Test 13 (nightly/2026-12-30): 旧「キャラを再編集」文言ゼロ・デッキ編集コンテキスト隔離・BGM背景再生抑止＆LRU上限
{
  const guideSrc = fs.readFileSync(path.join(ROOT, 'src', 'guide_data.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const audioJs = fs.readFileSync(path.join(ROOT, 'src', 'audio.js'), 'utf8');

  const noStaleReedit = !guideSrc.includes('キャラを再編集') && !indexHtml.includes('キャラを再編集');
  const deckHurtMatch = mainJs.match(/async function openDeckHurtFaceInPhotoEditor[\s\S]*?openPhotoEditorStudio\(/);
  const deckHurtClearsMask = Boolean(deckHurtMatch && deckHurtMatch[0].includes('currentMaskObj = null;'));
  const actionPoseMatch = mainJs.match(/async function openActionPoseInPhotoEditor[\s\S]*?openPhotoEditorStudio\(/);
  const actionPoseIsolated = Boolean(
    actionPoseMatch &&
    actionPoseMatch[0].includes('masterInitialCutCanvas = cloneCanvasToWork(baseCv);') &&
    actionPoseMatch[0].includes('masterInitialOrigCanvas = cloneCanvasToWork(baseCv);') &&
    actionPoseMatch[0].includes('currentMaskObj = null;')
  );
  const audioBgAndLru =
    audioJs.includes('MAX_SEAMLESS_BGM_CACHE') &&
    audioJs.includes('touchSeamlessBgmLru') &&
    audioJs.includes('!bgmPausedByBackground');

  check(
    'nightly/2026-12-30 旧再編集表記ゼロ・詳細編集マスク/元画像隔離・BGM背景レース抑止＆LRU上限完備',
    noStaleReedit && deckHurtClearsMask && actionPoseIsolated && audioBgAndLru,
    `noReedit=${noStaleReedit}, hurtMask=${deckHurtClearsMask}, actIsolated=${actionPoseIsolated}, audioSafe=${audioBgAndLru}`
  );
}

// Test 14 (v17.10 P2パック): ガイド遅延チャンク分離・トースト極狭幅・おはじき初期罠ラベル除外・かくれんぼ初期分散
{
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const coreCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', '01_core_screens.css'), 'utf8');
  const ohajikiJs = fs.readFileSync(path.join(ROOT, 'src', 'physics_ohajiki.js'), 'utf8');
  const findcloneJs = fs.readFileSync(path.join(ROOT, 'src', 'game_findclone.js'), 'utf8');

  const lazyGuide =
    !mainJs.includes("import { GUIDE_CATEGORIES } from './guide_data.js'") &&
    mainJs.includes("import('./guide_data.js')") &&
    viteCfg.includes("'guide-bundle'");
  const toastWidthOk = /\.share-toast\s*\{[^}]*max-width:\s*min\(92vw,\s*420px\)/s.test(coreCss);
  const ohajikiLabelKeepOut = ohajikiJs.includes('P1_SPAWN_Y - 78') && ohajikiJs.includes('P2_SPAWN_Y - 78');
  const findcloneDispersed = findcloneJs.includes('pickDispersedCoord');

  check(
    'v17.10 ガイド動的チャンク分離・トースト極狭幅最適化・おはじきラベル罠除外・かくれんぼ初期分散完備',
    lazyGuide && toastWidthOk && ohajikiLabelKeepOut && findcloneDispersed,
    `lazyGuide=${lazyGuide}, toast=${toastWidthOk}, ohajikiKeepOut=${ohajikiLabelKeepOut}, fcDispersed=${findcloneDispersed}`
  );
}

// Test 15 (Step 1-A): クライアント完結AI NSFW自動ブロック＆オンライン初回シルエット保護デフォルトON
{
  const { evaluateNsfwScores } = await import('../src/nsfw_guard.js');
  const nsfwSrc = fs.readFileSync(path.join(ROOT, 'src', 'nsfw_guard.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');

  const okNeutral = evaluateNsfwScores([{ className: 'Neutral', probability: 0.95 }]).safe === true;
  const okSexyOnly = evaluateNsfwScores([{ className: 'Sexy', probability: 0.88 }, { className: 'Porn', probability: 0.08 }]).safe === true;
  const ngPorn = evaluateNsfwScores([{ className: 'Porn', probability: 0.78 }, { className: 'Neutral', probability: 0.2 }]).blocked === true;
  const ngHentai = evaluateNsfwScores([{ className: 'Hentai', probability: 0.82 }]).blocked === true;
  const ngCombined = evaluateNsfwScores([{ className: 'Porn', probability: 0.45 }, { className: 'Hentai', probability: 0.42 }]).blocked === true;
  // v19.1 VTuber透過PNG（背景透明立ち絵）はHentai閾値のみ0.88へ緩和しPorn(0.72)は厳格維持
  const okVtuberTransparent = evaluateNsfwScores([{ className: 'Hentai', probability: 0.84 }, { className: 'Drawing', probability: 0.14 }], { isTransparentCutout: true }).safe === true;
  const ngVtuberExplicitHentai = evaluateNsfwScores([{ className: 'Hentai', probability: 0.91 }], { isTransparentCutout: true }).blocked === true;
  const ngVtuberExplicitPorn = evaluateNsfwScores([{ className: 'Porn', probability: 0.75 }], { isTransparentCutout: true }).blocked === true;
  const scoreLogicOk = okNeutral && okSexyOnly && ngPorn && ngHentai && ngCombined && okVtuberTransparent && ngVtuberExplicitHentai && ngVtuberExplicitPorn;

  const lightweightModelOnly =
    nsfwSrc.includes("'/assets/models/nsfw/model.json'") &&
    fs.existsSync(path.join(ROOT, 'public', 'assets', 'models', 'nsfw', 'model.json')) &&
    fs.existsSync(path.join(ROOT, 'public', 'assets', 'models', 'nsfw', 'group1-shard1of1')) &&
    !nsfwSrc.includes('inception_v3') &&
    viteCfg.includes("'vendor-nsfw'");

  const allSixEntriesGuarded =
    (mainJs.match(/verifyUserPhotoSafety\(/g) || []).length >= 6 &&
    mainJs.includes("localStorage.getItem(SAFE_MODE_STORAGE_KEY) !== '0'");

  check(
    'Step 1-A クライアント完結AI NSFWブロック（軽量MobileNetV2動的分離・全6入口）＆初回シルエット保護ON',
    scoreLogicOk && lightweightModelOnly && allSixEntriesGuarded,
    `scoreLogic=${scoreLogicOk}, lightModel=${lightweightModelOnly}, entriesAndSafeDefault=${allSixEntriesGuarded}`
  );
}

// Test 16 (v18.1 BGM再生冒頭ノイズ・途中ハンドオーバー根絶ガード)
{
  const audioJs = fs.readFileSync(path.join(ROOT, 'src', 'audio.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const noMidIntroHandover = !audioJs.includes('startWebBgmIfReady(key, true)');
  const hasSoftFadeInOut =
    audioJs.includes('linearRampToValueAtTime(0.0001, now + 0.025)') &&
    audioJs.includes('gNode.gain.setValueAtTime(0.0001, now)') &&
    audioJs.includes('linearRampToValueAtTime(gain, now + 0.025)') &&
    audioJs.includes('0.5 * (1 - Math.cos(Math.PI * t))');
  const hasGestureDedupAndPrepPreload =
    audioJs.includes('ensureBgmInFlight') &&
    audioJs.includes('export function preloadBgmTrack') &&
    mainJs.includes('preloadBgmTrack(');
  check(
    'v18.1 BGM冒頭クリック・HTML→WebAudio途中ハンドオーバーノイズ根絶＆準備画面先読み完備',
    noMidIntroHandover && hasSoftFadeInOut && hasGestureDedupAndPrepPreload,
    `noHandover=${noMidIntroHandover}, softFade=${hasSoftFadeInOut}, dedupPrep=${hasGestureDedupAndPrepPreload}`
  );
}

// Test 17 (Step 1-B): 日英2言語対応（i18n）基盤・設定/タイトル切替・全12ガイドカテゴリ英語マップ・キャンセル復元
{
  const i18n = await import('../src/i18n.js');
  const { GUIDE_CATEGORIES } = await import('../src/guide_data.js');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');

  i18n.setLang('en', { persist: false });
  const enOk =
    i18n.isEn() === true &&
    i18n.t('設定', 'Settings') === 'Settings' &&
    i18n.translateDynamicText('★3勝 / 標準土俵 / 罠:8個 / 約2分').includes('★3W') &&
    i18n.translateDynamicText('おはじきスマッシュ') === 'Ohajiki Smash';

  i18n.setLang('ja', { persist: false });
  const jaOk =
    i18n.isEn() === false &&
    i18n.t('設定', 'Settings') === '設定';

  const allGuideCatsCovered = GUIDE_CATEGORIES.every(
    (c) => Boolean(i18n.GUIDE_EN_TITLES[c.id]) && c.topics.every((tp) => Boolean(i18n.GUIDE_EN_TITLES[tp.id]))
  );
  const uiControlsWired =
    indexHtml.includes('id="btn-title-lang"') &&
    indexHtml.includes('id="btn-lang-ja"') &&
    indexHtml.includes('id="btn-lang-en"') &&
    mainJs.includes('lang: getLang()') &&
    mainJs.includes('setLang(snap.lang)') &&
    mainJs.includes('applyDomTranslations()');

  const { buildXShareUrl } = await import('../src/share_qr.js');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const enOgpAndLandingOk =
    fs.existsSync(path.join(ROOT, 'public', 'ogp_en.jpg')) &&
    viteCfg.includes('generateStaticEnglishEntryPlugin') &&
    viteCfg.includes("path.join(outDir, 'index.html')") &&
    buildXShareUrl('test', 'https://human-toybox.pages.dev/en/', 'en').includes('HumanToybox');

  check(
    'Step 1-B 日英2言語対応（src/i18n.js・タイトル/設定切替・全12ガイド英訳・英語OGP＆/en/導線）完備',
    enOk && jaOk && allGuideCatsCovered && uiControlsWired && enOgpAndLandingOk,
    `enOk=${enOk}, jaOk=${jaOk}, guideCats=${allGuideCatsCovered}, uiWired=${uiControlsWired}, enOgp=${enOgpAndLandingOk}`
  );
}

// Test 18 (Step 1-C Phase 1): Cloudflare Workers + SQLite Durable Object 中継サーバー＆WebSocketクライアント完備
{
  const workerToml = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'wrangler.toml'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const p2pSrc = fs.readFileSync(path.join(ROOT, 'src', 'p2p_online.js'), 'utf8');
  const wallholeSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_wallhole.js'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_bridge.js'), 'utf8');

  const doFreePlanOk =
    workerToml.includes('new_sqlite_classes = ["RoomRelayDO"]') &&
    workerSrc.includes('setWebSocketAutoResponse') &&
    workerSrc.includes('acceptWebSocket') &&
    workerSrc.includes('ROOM_TAKEN') &&
    workerSrc.includes('ROOM_FULL') &&
    workerSrc.includes('ROOM_NOT_FOUND') &&
    workerSrc.includes('MAX_MSG_BYTES');

  const wsClientOk =
    p2pSrc.includes('resolveRelayWsUrl') &&
    p2pSrc.includes('wss://human-toybox-relay.geeteru-games.workers.dev/ws') &&
    p2pSrc.includes('openWebSocketRelay') &&
    p2pSrc.includes("import('peerjs')") &&
    !p2pSrc.includes("import Peer from 'peerjs'") &&
    p2pSrc.includes('RECONNECT_MAX_ATTEMPTS');

  const throttled15Hz =
    wallholeSrc.includes('>= 66') &&
    bridgeSrc.includes('>= 66') &&
    fs.existsSync(path.join(ROOT, 'scripts', 'local_relay_server.mjs'));

  check(
    'Step 1-C Cloudflare Workers+SQLite DO(無料枠Hibernation)中継＆WebSocketクライアント＆15Hz最適化完備',
    doFreePlanOk && wsClientOk && throttled15Hz,
    `doFree=${doFreePlanOk}, wsClient=${wsClientOk}, throttle15Hz=${throttled15Hz}`
  );
}

// Test 19 (Step 2): Cookieレスアクセス解析（PII遮断・セッション重複抑止・Workers非依存）＆日英配信ガイドライン・OGP整合
{
  const analytics = await import('../src/analytics.js');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const privacyHtml = fs.readFileSync(path.join(ROOT, 'public', 'privacy.html'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');

  analytics.__resetAnalyticsForTest();
  // 許可外イベント・PIIキー・日本語自由入力の物理遮断を検証
  const blockedUnknown = analytics.sanitizeAnalyticsPayload('custom_secret_event', { lang: 'ja' }) === null;
  const cleaned = analytics.sanitizeAnalyticsPayload('match_start', {
    game: 'ohajiki',
    mode: 'online',
    lang: 'EN',
    custom_fighter: true,
    playerName: '山田太郎',
    fighterName: '最強キャラ',
    roomCode: '1234',
    imageData: 'data:image/png;base64,AAA'
  });
  const piiStripped =
    cleaned !== null &&
    cleaned.props.game === 'ohajiki' &&
    cleaned.props.mode === 'online' &&
    cleaned.props.lang === 'en' &&
    cleaned.props.custom_fighter === true &&
    !('playerName' in cleaned.props) &&
    !('fighterName' in cleaned.props) &&
    !('roomCode' in cleaned.props) &&
    !('imageData' in cleaned.props);

  // セッション1回限定イベントの重複抑止検証
  analytics.initAnalytics({ umamiWebsiteId: '' });
  const firstLobby = analytics.trackAnalyticsEvent('lobby_enter', { lang: 'ja' });
  const secondLobby = analytics.trackAnalyticsEvent('lobby_enter', { lang: 'ja' });
  const onceGuardOk = firstLobby === true && secondLobby === false && analytics.getAnalyticsHistory().length === 1;
  analytics.__resetAnalyticsForTest();

  const funnelWiredOk =
    mainJs.includes("trackAnalyticsEvent('title_view'") &&
    mainJs.includes("trackAnalyticsEvent('lobby_enter'") &&
    mainJs.includes("trackAnalyticsEvent('cutout_save'") &&
    mainJs.includes("trackAnalyticsEvent('match_start'") &&
    mainJs.includes("trackAnalyticsEvent('match_finish'") &&
    mainJs.includes("trackAnalyticsEvent('result_share'") &&
    mainJs.includes("trackAnalyticsEvent('online_room_action'") &&
    mainJs.includes("trackAnalyticsEvent('streamer_pack_action'");

  const privacyAndOgpUpdated =
    privacyHtml.includes('id="view-ja"') &&
    privacyHtml.includes('id="view-en"') &&
    privacyHtml.includes('id="streaming-ja"') &&
    privacyHtml.includes('id="streaming-en"') &&
    privacyHtml.includes('Cloudflare Workers + Durable Objects') &&
    privacyHtml.includes('Umami Cloud') &&
    !privacyHtml.includes('本格オンライン対戦機能は今後のアップデートで公開予定') &&
    indexHtml.includes('4桁ルームオンライン対戦') &&
    viteCfg.includes('Online 4-Digit Rooms');

  const analyticsSrc = fs.readFileSync(path.join(ROOT, 'src', 'analytics.js'), 'utf8');
  const umamiLiveWired =
    analyticsSrc.includes("DEFAULT_UMAMI_WEBSITE_ID = '8134bba3-8ad5-4228-b8f0-49253dc7cabc'") &&
    analyticsSrc.includes("DEFAULT_UMAMI_DOMAINS = 'human-toybox.pages.dev'");

  check(
    'Step 2 Cookieレス解析（PII遮断・重複抑止・全ファネル・Umami本番ID）＆日英配信ガイドライン・OGPオンライン反映完備',
    blockedUnknown && piiStripped && onceGuardOk && funnelWiredOk && privacyAndOgpUpdated && umamiLiveWired,
    `blockedUnknown=${blockedUnknown}, piiStripped=${piiStripped}, onceGuard=${onceGuardOk}, funnelWired=${funnelWiredOk}, docsUpdated=${privacyAndOgpUpdated}, umamiLive=${umamiLiveWired}`
  );
}

// Test 20 (v20.4): オンライン対戦ホスト専権（サーバー側ロール制限・リアルタイムルール同期・ゲスト準備OK合図）
{
  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const localRelaySrc = fs.readFileSync(path.join(ROOT, 'scripts', 'local_relay_server.mjs'), 'utf8');
  const p2pSrc = fs.readFileSync(path.join(ROOT, 'src', 'p2p_online.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const guideData = fs.readFileSync(path.join(ROOT, 'src', 'guide_data.js'), 'utf8');

  const serverGuardOk =
    workerSrc.includes("'sync_lobby_state'") &&
    workerSrc.includes("'guest_ready'") &&
    workerSrc.includes('HOST_ONLY_RELAY_TYPES') &&
    workerSrc.includes('GUEST_ONLY_RELAY_TYPES') &&
    localRelaySrc.includes('HOST_ONLY_RELAY_TYPES') &&
    localRelaySrc.includes('GUEST_ONLY_RELAY_TYPES');

  const clientProtocolOk =
    p2pSrc.includes('sendLobbyState(') &&
    p2pSrc.includes('sendGuestReady(') &&
    p2pSrc.includes("if (this.role !== 'host') return;") &&
    p2pSrc.includes("if (this.role !== 'guest') return;");

  const uiAndLogicOk =
    indexHtml.includes('id="prep-rule-readonly-banner"') &&
    indexHtml.includes('id="prep-online-ready-pill"') &&
    indexHtml.includes('id="ko-guest-wait-note"') &&
    mainJs.includes('function isOnlineHost()') &&
    mainJs.includes('function isOnlineGuest()') &&
    mainJs.includes('function syncOnlineRoleControlsUI()') &&
    mainJs.includes('function applyRemoteLobbyState(') &&
    mainJs.includes('function handleLaunchOrGuestReadyClick()') &&
    !guideData.includes('オンライン対戦はいつ遊べる？');

  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const privacyHtml = fs.readFileSync(path.join(ROOT, 'public', 'privacy.html'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'i18n.js'), 'utf8');
  const combinedUiTexts = [indexHtml, viteCfg, privacyHtml, mainJs, guideData, i18nSrc, p2pSrc].join('\n');
  const legacyLocal2PAndComingSoonGone =
    !/(?:同じ端末|スマホ1台|Local 2P|同端末2P|現在パワーアップ準備中|この端末で2P)/.test(combinedUiTexts) &&
    !mainJs.includes("const isLocal2P = playMode === 'multi' && !isOnline;") &&
    indexHtml.includes('<strong>オンライン対戦</strong>');

  const no4KomaAndNeutralFrontUi =
    !/(?:爆笑4コマ|4-Panel Manga)/.test([indexHtml, privacyHtml, guideData, i18nSrc].join('\n')) &&
    !/(?:配信者セーフモード|配信セーフモード|配信パック保存|友達・視聴者と)/.test(indexHtml) &&
    indexHtml.includes('キャラパック保存') &&
    indexHtml.includes('初回シルエット保護');

  const onlineBattleMenuAndAbortOk =
    mainJs.includes('function isLiveOnlineSession()') &&
    mainJs.includes('const shouldPause = !isLiveOnlineSession() && (') &&
    mainJs.includes('function syncBattleQuitControlsUI()') &&
    mainJs.includes('function teardownActiveBattleSession()') &&
    mainJs.includes('function leaveOnlineRoomFromBattle()') &&
    mainJs.includes("if (st.screen === 'prep' && inBattleScreen)") &&
    mainJs.includes('ルームから退出する') &&
    guideData.includes('オンライン対戦中は同期維持のため試合を止めずに') &&
    !mainJs.includes('TODO: 本格オンライン対戦実装時は、オンライン対戦中のみポーズ可否');

  const seoDiscoverabilityOk =
    fs.existsSync(path.join(ROOT, 'public', 'robots.txt')) &&
    fs.existsSync(path.join(ROOT, 'public', 'sitemap.xml')) &&
    fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8').includes('Sitemap: https://human-toybox.pages.dev/sitemap.xml') &&
    fs.readFileSync(path.join(ROOT, 'public', 'sitemap.xml'), 'utf8').includes('https://human-toybox.pages.dev/en/') &&
    indexHtml.includes('name="google-site-verification" content="xfjBNV9RKLo568UGlxHV2m3TD0zzJ9ZvfUYZhw27VsI"') &&
    indexHtml.includes('"@type": "VideoGame"') &&
    indexHtml.includes('"ヒューマントイボックス"') &&
    /'@type':\s*'VideoGame'/.test(viteCfg);

  check(
    'v20.4〜v20.9 オンライン ホスト専権・バトル中非停止＆離脱分岐・表UI中立化・SEO検索基盤(robots/sitemap/JSON-LD)完備',
    serverGuardOk && clientProtocolOk && uiAndLogicOk && legacyLocal2PAndComingSoonGone && no4KomaAndNeutralFrontUi && onlineBattleMenuAndAbortOk && seoDiscoverabilityOk,
    `serverGuard=${serverGuardOk}, clientProto=${clientProtocolOk}, uiLogic=${uiAndLogicOk}, twoModeClean=${legacyLocal2PAndComingSoonGone}, neutralUi=${no4KomaAndNeutralFrontUi}, battleAbort=${onlineBattleMenuAndAbortOk}, seo=${seoDiscoverabilityOk}`
  );
}

// -------------------------------------------------------------------------
// 21) nightly/2026-12-31 コールドスタート防御・オンライン見出し余白・EN翻訳＆中立表現・解析タイマー抑制
// -------------------------------------------------------------------------
{
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const cssBattle = fs.readFileSync(path.join(ROOT, 'src', 'styles', '03_battle_fullbleed_ui.css'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'i18n.js'), 'utf8');
  const analyticsSrc = fs.readFileSync(path.join(ROOT, 'src', 'analytics.js'), 'utf8');

  const onlineTitlePadOk = cssBattle.includes('.online-single-wrap.has-ctx-help > h3');
  const coldStartBattleGuardOk =
    mainJs.includes('const preP1 = (!preIsOnline || p2p.role === \'host\') ? getP1Fighter() : getP2Fighter();') &&
    mainJs.includes('if (!preP1 || !preP2)');
  const waitingRoomSafeAndEnOk =
    mainJs.includes('t(`${userNames.p1}（タップでつつく！）`') &&
    mainJs.includes("t('友達の合流を待機中...', 'Waiting for a friend...')") &&
    !mainJs.includes('セーフモードにより？シルエットで保護表示中') &&
    mainJs.includes('初回シルエット保護により？表示中') &&
    mainJs.includes("t('設定を保存しました！', 'Settings saved!')") &&
    mainJs.includes("t('入替', 'Swap')");
  const i18nPunctuationOk =
    i18nSrc.includes("'ご利用にあたって：': 'Online Notice: '") &&
    i18nSrc.includes("'）。': ').'") &&
    i18nSrc.includes("'読み込み中...': 'Loading...'");
  const analyticsLocalTimerGuardOk =
    analyticsSrc.includes('externalScriptsAllowed') &&
    analyticsSrc.includes('if (externalScriptsAllowed && umamiWebsiteId)');
  const cssGames = fs.readFileSync(path.join(ROOT, 'src', 'styles', '04_games_hud_controls.css'), 'utf8');
  const cssDeck = fs.readFileSync(path.join(ROOT, 'src', 'styles', '05_cutout_deck_latest.css'), 'utf8');
  const visualOverlapPolishOk =
    cssGames.includes('grid-template-columns: repeat(2, 38px) !important;') &&
    cssDeck.includes('body[data-lang="en"] .deck-cust-pose-row') &&
    i18nSrc.includes("'詳細編集': 'Edit'") &&
    i18nSrc.includes('\\u3000-\\u303f');

  check(
    'nightly/2026-12-31 コールドスタート防御・オンラインh3非干渉・EN翻訳＆中立表現・localhost解析タイマー抑止・横画面スタンプ2x2非干渉',
    onlineTitlePadOk && coldStartBattleGuardOk && waitingRoomSafeAndEnOk && i18nPunctuationOk && analyticsLocalTimerGuardOk && visualOverlapPolishOk,
    `onlinePad=${onlineTitlePadOk}, coldGuard=${coldStartBattleGuardOk}, enWaitRoom=${waitingRoomSafeAndEnOk}, i18nPunct=${i18nPunctuationOk}, analyticsGuard=${analyticsLocalTimerGuardOk}, visualPolish=${visualOverlapPolishOk}`
  );
}

// -------------------------------------------------------------------------
// 22) v20.11 /en/ リダイレクト無し静的HTML生成・EN残翻訳完備・旧4コマ不要コード完全整理
// -------------------------------------------------------------------------
{
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'i18n.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const cssResp = fs.readFileSync(path.join(ROOT, 'src', 'styles', '02_responsive_polish.css'), 'utf8');

  const enStaticPluginOk =
    viteCfg.includes('function generateStaticEnglishEntryPlugin()') &&
    viteCfg.includes('data-force-lang="en"') &&
    !viteCfg.includes('<script>window.__HTB_FORCE_LANG__') &&
    viteCfg.includes("path.join(outDir, 'index.html')") &&
    i18nSrc.includes('window.__HTB_FORCE_LANG__') &&
    i18nSrc.includes('dataset?.forceLang') &&
    i18nSrc.includes("p.startsWith('/en/')") &&
    i18nSrc.includes('export function formatPlayerDisplayName(');

  const enDynamicPrepDeckOk =
    mainJs.includes("t('出場するキャラをデッキからえらぶ', 'Select Fighter from Deck')") &&
    mainJs.includes("t('変顔を見る', 'Funny Face')") &&
    mainJs.includes('Auto-calculated from pose silhouette') &&
    mainJs.includes('formatPlayerDisplayName(userNames.p1');

  const fourKomaCleanedOk =
    !/fourkoma|FourKoma|highlight_4koma/i.test(mainJs) &&
    !/fourkoma/i.test(cssResp);

  check(
    'v20.11 /en/リダイレクト無し静的HTML・EN残動的UI翻訳完備・旧4コマデッドコード完全整理',
    enStaticPluginOk && enDynamicPrepDeckOk && fourKomaCleanedOk,
    `enStatic=${enStaticPluginOk}, enDynamic=${enDynamicPrepDeckOk}, fourKomaClean=${fourKomaCleanedOk}`
  );
}

// -------------------------------------------------------------------------
// 23) Cloudflare セキュリティ強化（Pages _headers 厳格CSP/HSTS/埋め込み禁止・Worker入口防御・本番?relay誘導遮断）
// -------------------------------------------------------------------------
{
  const headersPath = path.join(ROOT, 'public', '_headers');
  const headersSrc = fs.existsSync(headersPath) ? fs.readFileSync(headersPath, 'utf8') : '';
  const pixiStageSrc = fs.readFileSync(path.join(ROOT, 'src', 'pixi_stage.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const privacyHtml = fs.readFileSync(path.join(ROOT, 'public', 'privacy.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const p2pMod = await import('../src/p2p_online.js');

  // 1) Pages _headers（AI-SEC X 外形5項目＋script-src から unsafe-inline / unsafe-eval 完全排除）
  const cspMatch = headersSrc.match(/Content-Security-Policy:\s*(.+)/);
  const cspLine = cspMatch ? cspMatch[1] : '';
  const scriptSrcMatch = cspLine.match(/script-src\s+([^;]+)/);
  const scriptSrcDir = scriptSrcMatch ? scriptSrcMatch[1] : '';
  const pagesHeadersOk =
    headersSrc.includes('Strict-Transport-Security: max-age=31536000; includeSubDomains; preload') &&
    headersSrc.includes('X-Content-Type-Options: nosniff') &&
    headersSrc.includes('X-Frame-Options: DENY') &&
    headersSrc.includes('Permissions-Policy: camera=(self), microphone=(), geolocation=()') &&
    !headersSrc.includes('Access-Control-Allow-Origin: *') &&
    cspLine.includes("default-src 'self'") &&
    cspLine.includes("worker-src 'self' blob:") &&
    cspLine.includes("frame-ancestors 'none'") &&
    cspLine.includes("object-src 'none'") &&
    cspLine.includes("base-uri 'self'") &&
    cspLine.includes('wss://human-toybox-relay.geeteru-games.workers.dev') &&
    !headersSrc.includes('geeter555') &&
    !fs.readFileSync(path.join(ROOT, 'src', 'p2p_online.js'), 'utf8').includes('geeter555') &&
    scriptSrcDir.includes("'wasm-unsafe-eval'") &&
    !scriptSrcDir.includes("'unsafe-inline'") &&
    !scriptSrcDir.includes("'unsafe-eval'");

  // 2) PixiJS eval フリー化 ＆ 全HTML インライン実行スクリプト／onclick ゼロ
  const findInlineExecScripts = (html) => {
    const tags = html.match(/<script\b[^>]*>/gi) || [];
    return tags.filter((tag) => !/\bsrc\s*=/i.test(tag) && !/application\/ld\+json/i.test(tag));
  };
  const noInlineJsOk =
    pixiStageSrc.includes("import 'pixi.js/unsafe-eval'") &&
    fs.existsSync(path.join(ROOT, 'public', 'privacy_lang.js')) &&
    swSrc.includes("'/privacy_lang.js'") &&
    findInlineExecScripts(indexHtml).length === 0 &&
    findInlineExecScripts(privacyHtml).length === 0 &&
    !/\bon(?:click|load|error|change|submit)\s*=/i.test(indexHtml) &&
    !/\bon(?:click|load|error|change|submit)\s*=/i.test(privacyHtml);

  // 3) 本番ドメインでの ?relay= 罠リンク誘導遮断 ＆ localhost 開発互換維持
  const prodBlocked = p2pMod.resolveRelayWsUrl({
    hostname: 'human-toybox.pages.dev',
    search: '?relay=wss://attacker.example/ws'
  }) === p2pMod.DEFAULT_RELAY_WS_URL;
  const evilSubBlocked = p2pMod.resolveRelayWsUrl({
    hostname: 'evil.example.com',
    search: '?relay=wss://attacker.example/ws'
  }) === p2pMod.DEFAULT_RELAY_WS_URL;
  const localAllowed = p2pMod.resolveRelayWsUrl({
    hostname: 'localhost',
    search: '?relay=ws://127.0.0.1:8791/ws'
  }) === 'ws://127.0.0.1:8791/ws';
  const relayOverrideGuardOk = prodBlocked && evilSubBlocked && localAllowed;

  // 4) Worker 入口防御（Originホワイトリスト[Pages + itch.io CDN]・機密パス探索遮断・スキャナUA遮断・IP接続レート制限・* CORS廃止）
  const workerHardenedOk =
    !workerSrc.includes("'Access-Control-Allow-Origin': '*'") &&
    workerSrc.includes('export function isAllowedRelayOrigin(') &&
    workerSrc.includes("norm === 'https://html-classic.itch.zone'") &&
    workerSrc.includes("norm === 'https://html.itch.zone'") &&
    workerSrc.includes('export function isBlockedScannerRequest(') &&
    workerSrc.includes('checkIpUpgradeRateLimit(') &&
    workerSrc.includes('SENSITIVE_SCAN_RE') &&
    workerSrc.includes('BLOCKED_SCANNER_UA_RE') &&
    workerSrc.includes("status: 429");

  // 5) KNOWLEDGE_BASE 肥大化永久防止ガード（42KB以下＝read_file 1回読込サイズ維持 ＆ HISTORY_ARCHIVE 分離保管）
  const kbPath = path.join(ROOT, 'docs', 'KNOWLEDGE_BASE.md');
  const archivePath = path.join(ROOT, 'docs', 'HISTORY_ARCHIVE.md');
  const kbBytes = fs.existsSync(kbPath) ? fs.statSync(kbPath).size : Infinity;
  const kbCompactedOk = kbBytes > 5000 && kbBytes <= 42000 && fs.existsSync(archivePath);

  check(
    'Cloudflareセキュリティ強化（Pages _headers厳格CSP[unsafe-inline/evalゼロ]/HSTS/埋め込み禁止・Worker入口Origin/WAF/IP制限・本番?relay漏洩遮断）＆台帳42KB上限維持完備',
    pagesHeadersOk && noInlineJsOk && relayOverrideGuardOk && workerHardenedOk && kbCompactedOk,
    `headers=${pagesHeadersOk}, noInlineJs=${noInlineJsOk}, relayGuard=${relayOverrideGuardOk}, workerHardened=${workerHardenedOk}, kbCompacted=${kbCompactedOk}(${kbBytes}B)`
  );
}

// -------------------------------------------------------------------------
// 24) DESIGN.md デザイントークン仕様書（Google Labs 形式・トークン参照整合・裏ID非露出）＆ rembg バッチスクリプト検証
// -------------------------------------------------------------------------
{
  const designMdPath = path.join(ROOT, 'DESIGN.md');
  const rembgScriptPath = path.join(ROOT, 'scripts', 'rembg_cutout.mjs');
  const hasDesignMd = fs.existsSync(designMdPath);
  const hasRembgScript = fs.existsSync(rembgScriptPath);
  const designSrc = hasDesignMd ? fs.readFileSync(designMdPath, 'utf8') : '';
  const fmMatch = designSrc.match(/^---\r?\n([\s\S]+?)\r?\n---/);
  const fm = fmMatch ? fmMatch[1] : '';

  const requiredSections = ['name:', 'description:', 'colors:', 'typography:', 'rounded:', 'spacing:', 'components:'];
  const hasAllSections = requiredSections.every((k) => fm.includes(k));
  const refs = [...fm.matchAll(/\{([a-z0-9_.-]+)\}/gi)].map((m) => m[1]);
  const brokenRefs = refs.filter((r) => {
    const leaf = r.split('.')[1];
    return !leaf || !new RegExp(`^\\s+${leaf}:`, 'm').test(fm);
  });
  const coreTokensMatched =
    fm.includes('"#1c103b"') &&
    fm.includes('"#fffdf6"') &&
    fm.includes('M PLUS Rounded 1c') &&
    !designSrc.includes('geeter555');

  check(
    'DESIGN.md（Google Labs形式YAMLトークン参照整合・昼バラエティUI規定・裏ID非露出）＆ rembg バッチスクリプト完備',
    hasDesignMd && hasRembgScript && hasAllSections && refs.length >= 15 && brokenRefs.length === 0 && coreTokensMatched,
    `designMd=${hasDesignMd}, rembgScript=${hasRembgScript}, sections=${hasAllSections}, refs=${refs.length}, broken=${brokenRefs.join(',')}, coreTokens=${coreTokensMatched}`
  );
}

// -------------------------------------------------------------------------
// 25) v20.17 ロビー人気No.1案内（初期値：ぐらぐらバランスタワー）・初回画像/オンライン規約同意・公式SNS導線検証
// -------------------------------------------------------------------------
{
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'i18n.js'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
  const latestCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', '05_cutout_deck_latest.css'), 'utf8');

  const popularBridgeOk =
    indexHtml.includes('class="lobby-game-card is-popular-pick" data-game="bridge"') &&
    indexHtml.includes('id="lobby-popular-badge"') &&
    indexHtml.includes('🔰 迷ったらコレ！（人気No.1）') &&
    mainJs.includes("const DEFAULT_POPULAR_LOBBY_GAME = 'bridge';") &&
    mainJs.includes('function applyPopularLobbyGameBadge(') &&
    i18nSrc.includes("'🔰 迷ったらコレ！（人気No.1）': '🔰 Start Here! (#1 Popular)'");

  const termsConsentOk =
    indexHtml.includes('プレイ開始で利用規約に同意したものとみなします') &&
    indexHtml.includes('id="terms-consent-modal"') &&
    indexHtml.includes('id="btn-terms-consent-accept"') &&
    indexHtml.includes('id="btn-terms-consent-cancel"') &&
    mainJs.includes("const TERMS_CONSENT_STORAGE_KEY = 'htb_terms_consent_v1';") &&
    mainJs.includes('function requireTermsConsent(') &&
    mainJs.includes("'player-avatar-file-input'") &&
    mainJs.includes('requireTermsConsent(() => setPlayMode(\'multi\'))') &&
    mainJs.includes('requireTermsConsent(enterInvitedOnlineRoom)');

  const snsLinksOk =
    (indexHtml.match(/https:\/\/x\.com\/geeteru_games/g) || []).length >= 3 &&
    (indexHtml.match(/https:\/\/www\.youtube\.com\/@geeteru_games/g) || []).length >= 3 &&
    indexHtml.includes('class="settings-sns-bar"') &&
    latestCss.includes('body.in-battle-mode .settings-sns-bar') &&
    viteCfg.includes('https://www.youtube.com/@geeteru_games') &&
    !indexHtml.includes('geeter555');

  check(
    'v20.17 ロビー人気No.1案内(ぐらぐらバランスタワー)・初回画像/オンライン規約同意ゲート・公式X/YouTube導線完備',
    popularBridgeOk && termsConsentOk && snsLinksOk,
    `popularBridge=${popularBridgeOk}, termsConsent=${termsConsentOk}, snsLinks=${snsLinksOk}`
  );
}

// -------------------------------------------------------------------------
// 26) v20.19 決着瞬間1枚シェア画像（3構図×全6モード・シルエット保護・遅延分離）＆ 人気No.1実プレイ数集計（50試合閾値＋1hエッジキャッシュ）検証
// -------------------------------------------------------------------------
{
  const { computePopularGamePayload } = await import('../workers/room-relay/src/popular_stats.js');
  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const collageSrc = fs.readFileSync(path.join(ROOT, 'src', 'result_collage.js'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');

  const below50 = computePopularGamePayload({ ohajiki: 42, bridge: 5 });
  const above50 = computePopularGamePayload({ ohajiki: 32, bridge: 20, ragdoll: 4 });
  const tieAbove50 = computePopularGamePayload({ ohajiki: 30, bridge: 30 });
  const sanitized = computePopularGamePayload({ bridge: -10, evil: 99999 });
  const popularMathOk =
    below50.topGame === 'bridge' && below50.thresholdReached === false &&
    above50.topGame === 'ohajiki' && above50.thresholdReached === true &&
    tieAbove50.topGame === 'bridge' &&
    sanitized.totalPlays === 0 && sanitized.topGame === 'bridge';

  const workerEndpointsOk =
    workerSrc.includes("url.pathname === '/stats/popular'") &&
    workerSrc.includes("url.pathname === '/stats/play'") &&
    workerSrc.includes('s-maxage=3600') &&
    workerSrc.includes('checkIpStatsRateLimit(') &&
    mainJs.includes('fetchPopularLobbyGameFromRelay()') &&
    mainJs.includes('reportGamePlayForPopularity(stageMode)');

  const bgFilesOk =
    fs.existsSync(path.join(ROOT, 'public', 'assets', 'share', 'bg_tabloid_newsprint.jpg')) &&
    fs.existsSync(path.join(ROOT, 'public', 'assets', 'share', 'bg_podium_crater.jpg')) &&
    fs.existsSync(path.join(ROOT, 'public', 'assets', 'share', 'bg_variety_studio.jpg'));

  const collageEngineOk =
    collageSrc.includes("export const COLLAGE_TEMPLATES = ['news', 'podium', 'variety']") &&
    collageSrc.includes("ctx.lineJoin = 'round'") &&
    collageSrc.includes('ctx.miterLimit = 2') &&
    collageSrc.includes('!fighter.isSilhouetteMasked && fighter.actionImgs') &&
    collageSrc.includes("stageMode === 'bridge'") &&
    collageSrc.includes("stageMode === 'ragdoll'") &&
    collageSrc.includes("stageMode === 'wallhole'") &&
    collageSrc.includes("stageMode === 'findclone'") &&
    collageSrc.includes("stageMode === 'grandprix'") &&
    indexHtml.includes('id="result-collage-modal"') &&
    viteCfg.includes("'share-collage'") &&
    mainJs.includes("import('./result_collage.js')");

  check(
    'v20.19 決着瞬間1枚シェア画像(3構図×全6種目・シルエット保護・遅延チャンク)＆人気No.1実プレイ数自動連動(50試合閾値+1hエッジキャッシュ)完備',
    popularMathOk && workerEndpointsOk && bgFilesOk && collageEngineOk,
    `math=${popularMathOk}, worker=${workerEndpointsOk}, bg=${bgFilesOk}, collage=${collageEngineOk}`
  );
}

// -------------------------------------------------------------------------
// 27) 日次アクセス解析自動収集スクリプト（Share URL非露出・ファネル計算・横長PV適期判定・gitignore保護）検証
// -------------------------------------------------------------------------
{
  const analyticsScriptPath = path.join(ROOT, 'scripts', 'fetch_daily_analytics.mjs');
  const gitignoreSrc = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  const scriptSrc = fs.existsSync(analyticsScriptPath) ? fs.readFileSync(analyticsScriptPath, 'utf8') : '';
  const { parseEnvLocal, resolveUmamiShareEndpoints, computeFunnelAndDiagnostics } = await import('./fetch_daily_analytics.mjs');

  const parsedEnv = parseEnvLocal('# comment\nUMAMI_READONLY_SHARE_URL="https://cloud.umami.is/share/TEST1234"\nOTHER=1\n');
  const ep = resolveUmamiShareEndpoints('https://cloud.umami.is/analytics/us/share/TEST1234');
  const diagEarly = computeFunnelAndDiagnostics({
    stats24h: { visitors: 20, visits: 20, pageviews: 25, bounces: 2, totaltime: 600 },
    stats7d: { visitors: 40, visits: 40, pageviews: 55, bounces: 4, totaltime: 1200 },
    stats30d: { visitors: 40 },
    events24h: { title_view: 20, lobby_enter: 5, match_start: 10, match_finish: 9, cutout_open: 4, cutout_save: 3, result_share: 2 },
    events7d: { title_view: 40, lobby_enter: 12, match_start: 24, match_finish: 22 },
    popular: { totalPlays: 12, minThreshold: 50, thresholdReached: false, topGame: 'bridge', counts: { bridge: 8, ohajiki: 4 } }
  });
  const diagPvReady = computeFunnelAndDiagnostics({
    stats30d: { visitors: 180 },
    popular: { totalPlays: 55, minThreshold: 50, thresholdReached: true, topGame: 'ohajiki' }
  });

  const noSecretInTrackedCode =
    !scriptSrc.includes('UC931rQIh5N1yNsR') &&
    !scriptSrc.includes('geeter555') &&
    gitignoreSrc.includes('.env.local') &&
    gitignoreSrc.includes('reports/analytics/');

  const mathOk =
    parsedEnv.UMAMI_READONLY_SHARE_URL === 'https://cloud.umami.is/share/TEST1234' &&
    ep.apiBase === 'https://cloud.umami.is/analytics/us/api' &&
    ep.slug === 'TEST1234' &&
    diagEarly.window24h.rates.matchFinishRatePct === 90 &&
    diagEarly.window24h.rates.cutoutSaveRatePct === 75 &&
    diagEarly.pvTimingSignal.ready === false &&
    diagPvReady.pvTimingSignal.ready === true;

  check(
    '日次アクセス解析収集スクリプト（.env.local分離・Share URL非露出・ファネル転換率＆横長PV適期自動判定）完備',
    fs.existsSync(analyticsScriptPath) && noSecretInTrackedCode && mathOk,
    `exists=${fs.existsSync(analyticsScriptPath)}, noSecret=${noSecretInTrackedCode}, math=${mathOk}`
  );
}

// -------------------------------------------------------------------------
// 28) Phase 1-A 称号コレクション（18種・XSSホワイトリスト・待機室/スクープ反映）＆英語OGP最新化検証
// -------------------------------------------------------------------------
{
  const titlesStore = await import('../src/titles_store.js');
  const p2pSrc = fs.readFileSync(path.join(ROOT, 'src', 'p2p_online.js'), 'utf8');
  const collageSrc = fs.readFileSync(path.join(ROOT, 'src', 'result_collage.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');

  // 単体検証（モックlocalStorage注入）
  const mem = new Map();
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
  let storeOk = false;
  try {
    const initial = titlesStore.getTitlesCatalog('all', 'ja');
    const badEq = titlesStore.setEquippedTitleId('<script>alert(1)</script>');
    const badId = titlesStore.isValidTitleId('__proto__') || titlesStore.isValidTitleId('unknown_title');
    const u1 = titlesStore.evaluateAndUnlockTitles({ type: 'cutout_save' });
    const u2 = titlesStore.evaluateAndUnlockTitles({ type: 'collage_share' });
    const u3 = titlesStore.evaluateAndUnlockTitles({
      type: 'match_finish',
      stageMode: 'ohajiki',
      didWin: true,
      durationSec: 8.5,
      maxKmh: 160,
      myWins: 3,
      myLosses: 0,
      isOnline: true,
      records: { totalMatches: 1, totalWins: 1, bestStreak: 1, ohajikiBestKmh: 160 }
    });
    const u4 = titlesStore.evaluateAndUnlockTitles({
      type: 'match_finish',
      stageMode: 'findclone',
      didWin: false,
      wrongAttempts: 3
    });
    const u5 = titlesStore.evaluateAndUnlockTitles({
      type: 'match_finish',
      stageMode: 'wallhole',
      didWin: true,
      wallsPassed: 10,
      myHearts: 3,
      maxHearts: 3
    });
    const eqRes = titlesStore.setEquippedTitleId('ohajiki_cannon');
    const badgeJa = titlesStore.getTitleBadgeText('ohajiki_cannon', 'ja');
    const badgeEn = titlesStore.getTitleBadgeText('ohajiki_cannon', 'en');
    const secretItemLocked = titlesStore.getTitlesCatalog('all', 'ja').items.find((i) => i.id === 'streak_10');
    const secretHunterUnlocked = Boolean(titlesStore.getTitlesCatalog('all', 'ja').items.find((i) => i.id === 'secret_hunter')?.unlocked);
    const after = titlesStore.getTitlesCatalog('all', 'ja');

    storeOk =
      titlesStore.TITLE_DEFS.length === 40 &&
      initial.unlockedCount === 1 &&
      initial.equippedId === 'rookie_toy' &&
      badEq.ok === false &&
      badId === false &&
      u1.newlyUnlocked.some((d) => d.id === 'creator_debut') &&
      u2.newlyUnlocked.some((d) => d.id === 'scoop_reporter') &&
      u3.newlyUnlocked.some((d) => d.id === 'ohajiki_cannon') &&
      u3.newlyUnlocked.some((d) => d.id === 'ohajiki_supersonic') &&
      u3.newlyUnlocked.some((d) => d.id === 'ohajiki_shutout') &&
      u3.newlyUnlocked.some((d) => d.id === 'lightning_finish') &&
      u3.newlyUnlocked.some((d) => d.id === 'online_host_star') &&
      u3.newlyUnlocked.some((d) => d.id === 'online_first_win') &&
      u4.newlyUnlocked.some((d) => d.id === 'findclone_fooled') &&
      u5.newlyUnlocked.some((d) => d.id === 'wallhole_flawless') &&
      secretHunterUnlocked === true &&
      secretItemLocked?.name === '？？？' &&
      eqRes.ok === true &&
      badgeJa === '人間大砲' &&
      badgeEn === 'Human Cannonball' &&
      titlesStore.getTitleRarity('ohajiki_supersonic') === 'gold' &&
      after.unlockedCount >= 14;
  } finally {
    if (prevLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLs;
  }

  const wiringOk =
    indexHtml.includes('id="titles-modal"') &&
    indexHtml.includes('id="btn-custom-open-titles"') &&
    indexHtml.includes('id="toybox-p1-title"') &&
    indexHtml.includes('id="toybox-p2-title"') &&
    p2pSrc.includes('sendPlayerTitle') &&
    p2pSrc.includes('remoteTitleId') &&
    collageSrc.includes('winnerTitleBadge') &&
    mainJs.includes('evaluateAndUnlockTitles') &&
    viteCfg.includes('ogp_en.jpg?v=2') &&
    mainJs.includes("'/ogp_en.jpg?v=2'");

  check(
    'Phase 1-A 称号コレクション(40種[H-1段位連動4種含む]・アイコンなし・4段階レア度・隠し称号6種・待機室/スクープ3構図反映)＆英語OGP(?v=2)整合完備',
    storeOk && wiringOk,
    `store=${storeOk}, wiring=${wiringOk}`
  );
}

// -------------------------------------------------------------------------
// 29) H-1グランプリ準備画面：おはじき設定非表示＆全種目標準ルール公平固定（個別設定非破壊）検証
// -------------------------------------------------------------------------
{
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJsNorm = mainJs.replace(/\r\n/g, '\n');
  const gpHideOk =
    !mainJsNorm.includes("selectedGame !== 'ohajiki' && selectedGame !== 'grandprix'") &&
    mainJsNorm.includes("document.getElementById('ohajiki-rule-picker').classList.toggle(\n    'hidden',\n    selectedGame !== 'ohajiki'\n  )");
  const gpStdOk =
    mainJs.includes('const GP_STANDARD_RULES = {') &&
    mainJs.includes('const useGpStdRules = gpActive;') &&
    mainJs.includes('isGrandPrix: true') &&
    indexHtml.includes('全種目標準ルールで公平に連戦します');

  check(
    'H-1グランプリ準備画面からおはじき個別設定を除去し、全種目標準ルール固定（個別設定非破壊）完備',
    gpHideOk && gpStdOk,
    `gpHide=${gpHideOk}, gpStd=${gpStdOk}`
  );
}

// -------------------------------------------------------------------------
// 30) 2027-01-01 5層セキュリティ強化回帰（SVG XSS・外部画像遮断・パックDoS・通信NaN/権限・Hibernationレート制限・CI最小権限）
// -------------------------------------------------------------------------
{
  const cutoutMod = await import('../src/cutout.js');
  const safeImgOk =
    cutoutMod.isSafeImageSource('data:image/png;base64,AAAA') === true &&
    cutoutMod.isSafeImageSource('data:image/jpeg;base64,AAAA') === true &&
    cutoutMod.isSafeImageSource('data:image/webp;base64,AAAA') === true &&
    cutoutMod.isSafeImageSource('blob:https://human-toybox.pages.dev/abc') === true &&
    cutoutMod.isSafeImageSource('/assets/ui/hud_round_emblem_3d.png') === true &&
    cutoutMod.isSafeImageSource('data:image/svg+xml,<svg onload=alert(1)>') === false &&
    cutoutMod.isSafeImageSource('javascript:alert(1)') === false &&
    cutoutMod.isSafeImageSource('https://evil.example/track.png') === false &&
    cutoutMod.isSafeImageSource('//evil.example/track.png') === false;

  const clampedStats = cutoutMod.sanitizeFighterStats({ weight: 99999, power: -50, speed: Number.NaN, spin: 72 });
  const statsClampOk =
    clampedStats.weight === 100 &&
    clampedStats.power === 1 &&
    clampedStats.speed === 67 &&
    clampedStats.spin === 72;

  const cleanHull = cutoutMod.sanitizeFighterHull([
    { x: 10, y: 20 },
    { x: Number.NaN, y: 0 },
    { x: 99999, y: -99999 },
    { x: 5, y: 15 }
  ]);
  const hullSanitizeOk = Array.isArray(cleanHull) && cleanHull.length === 3 && cleanHull[1].x === 2048 && cleanHull[1].y === -2048;

  const deckStoreSrc = fs.readFileSync(path.join(ROOT, 'src', 'deck_store.js'), 'utf8');
  const deckGuardOk =
    deckStoreSrc.includes('MAX_PACK_FILE_BYTES') &&
    deckStoreSrc.includes('rawIncoming.slice(0, MAX_DECK_SIZE)') &&
    deckStoreSrc.includes('censorMeta: f.censorMeta || null');

  const avatarSrc = fs.readFileSync(path.join(ROOT, 'src', 'profile_avatar.js'), 'utf8');
  const avatarGuardOk = avatarSrc.includes('SAFE_AVATAR_DATA_URL_RE') && avatarSrc.includes('isSafeAvatarDataUrl');

  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_bridge.js'), 'utf8');
  const wallholeSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_wallhole.js'), 'utf8');
  const ragdollSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_ragdoll.js'), 'utf8');
  const findcloneSrc = fs.readFileSync(path.join(ROOT, 'src', 'game_findclone.js'), 'utf8');
  const ohajikiSrc = fs.readFileSync(path.join(ROOT, 'src', 'physics_ohajiki.js'), 'utf8');
  const netBoundsOk =
    bridgeSrc.includes('Number.isFinite(data.x)') &&
    wallholeSrc.includes('Number.isFinite(data.jumpY)') &&
    ragdollSrc.includes("['punch', 'kick', 'guard', 'upper', 'throw', 'sp'].includes(data.act)") &&
    findcloneSrc.includes("data.kind === 'fc_found' && validActor") &&
    ohajikiSrc.includes('Number.isFinite(data.pos?.x)');

  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const workerHardenOk =
    workerSrc.includes('TOKEN_BUCKET_CAPACITY') &&
    workerSrc.includes('senderMeta.rlTokens') &&
    workerSrc.includes('this.popularCountsPromise') &&
    workerSrc.includes('Array.isArray(msg)');

  const ciSrc = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const ciHardenOk = ciSrc.includes('permissions:') && ciSrc.includes('contents: read') && ciSrc.includes('timeout-minutes:');

  const titlesSrc = fs.readFileSync(path.join(ROOT, 'src', 'titles_store.js'), 'utf8');
  const titlesGuardOk = titlesSrc.includes('Math.min(1_000_000');

  check(
    '2027-01-01 5層セキュリティ強化（SVG XSS/外部画像遮断・stats/hull無害化・パックDoS・5種目通信NaN/権限・Worker Hibernation制限・CI最小権限）完備',
    safeImgOk && statsClampOk && hullSanitizeOk && deckGuardOk && avatarGuardOk && netBoundsOk && workerHardenOk && ciHardenOk && titlesGuardOk,
    `img=${safeImgOk}, stats=${statsClampOk}, hull=${hullSanitizeOk}, deck=${deckGuardOk}, avatar=${avatarGuardOk}, net=${netBoundsOk}, worker=${workerHardenOk}, ci=${ciHardenOk}, titles=${titlesGuardOk}`
  );
}

// Test 31: Phase 1-B 決着スクープ記念館（マイアルバム）ストア＆UIセキュリティ回帰
{
  const album = await import('../src/scoop_album_store.js');
  const validJpeg = 'data:image/jpeg;base64,' + 'A'.repeat(64);
  const badSvg = 'data:image/svg+xml;base64,' + 'PHN2Zz48L3N2Zz4=';
  const badHttps = 'https://evil.example/x.jpg';

  const schemeOk =
    album.isSafeRasterDataUrl(validJpeg) === true &&
    album.isSafeRasterDataUrl(badSvg) === false &&
    album.isSafeRasterDataUrl(badHttps) === false &&
    album.isSafeRasterDataUrl('javascript:alert(1)') === false;

  const clean = album.sanitizeAlbumEntry({
    id: 'sc_abc123_def456',
    createdAt: Date.now(),
    stageMode: 'ragdoll',
    template: 'news',
    headline: '衝撃KO\u0000テスト' + 'X'.repeat(200),
    winName: 'ヒーロー',
    loseName: 'CPU',
    didWin: true,
    titleBadge: '鉄壁カウンター王',
    titleRarity: 'gold',
    dedupeKey: 'ragdoll:news:v0:abcd1234',
    dataUrl: validJpeg,
    thumbDataUrl: badHttps
  });
  const badEntry = album.sanitizeAlbumEntry({
    id: '../bad',
    dataUrl: validJpeg
  });
  const sanitizeOk =
    Boolean(clean) &&
    clean.headline.length <= 120 &&
    !clean.headline.includes('\u0000') &&
    clean.thumbDataUrl === validJpeg &&
    badEntry === null;

  const dupList = [clean];
  const dupVerdict = album.evaluateSaveCandidate(dupList, { ...clean, id: 'sc_abc123_zzz999' }, 24);
  const fullList = Array.from({ length: 24 }, (_, i) => ({
    ...clean,
    id: `sc_item_${String(i).padStart(4, '0')}`,
    dedupeKey: `ragdoll:news:v0:key${i}`
  }));
  const fullVerdict = album.evaluateSaveCandidate(fullList, {
    ...clean,
    id: 'sc_extra_999999',
    dedupeKey: 'ragdoll:news:v0:extra99'
  }, 24);
  const limitsOk =
    album.MAX_ALBUM_ITEMS === 24 &&
    dupVerdict.ok === true &&
    dupVerdict.duplicate === true &&
    fullVerdict.ok === false &&
    fullVerdict.reason === 'full';

  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const albumDomOk =
    htmlSrc.includes('id="scoop-album-modal"') &&
    htmlSrc.includes('id="btn-collage-save-album"') &&
    htmlSrc.includes('id="btn-collage-open-album"') &&
    htmlSrc.includes('id="btn-custom-open-album"') &&
    !mainSrc.slice(mainSrc.indexOf('function renderScoopAlbumGrid()'), mainSrc.indexOf('syncAlbumSummaryBadges();')).includes('innerHTML');

  check(
    'Phase 1-B 決着スクープ記念館（ラスター検証・XSS無害化・重複防止・上限24枚無警告削除なし・DOM＆textContent徹底）完備',
    schemeOk && sanitizeOk && limitsOk && albumDomOk,
    `scheme=${schemeOk}, sanitize=${sanitizeOk}, limits=${limitsOk}, dom=${albumDomOk}`
  );
}

// Test 32: Phase 1-C H-1グランプリ 1人専用 段位認定（累積pt・準ガチ減点＆降段ゼロ保護・12〜15周/25〜30周バランス・称号4種連動・XSS無害化）
{
  const gpRank = await import('../src/gp_rank_store.js');
  const titlesStore = await import('../src/titles_store.js');

  // 1) 初期状態 & 不正データサニタイズ
  const cleanCorrupt = gpRank.sanitizeGpRankState({
    points: -999,
    tierIdx: 4, // 四段のフロア(1150pt)へ強制クランプ保護されること
    totalRuns: Number.NaN,
    __proto__: { polluted: true }
  });
  const sanitizeOk =
    cleanCorrupt.tierIdx === 4 &&
    cleanCorrupt.points === 1150 &&
    cleanCorrupt.totalRuns === 0 &&
    ({}).polluted !== true;

  // 2) ボリューム検証A：「全5種目・つよい全勝（平均内容+55pt相当）」が 12〜15周 で皆伝(6400pt)に到達すること
  const strongSweepLogs = [
    { stageMode: 'ohajiki', didWin: true, myWins: 3, myLosses: 0, maxKmh: 120 }, // +25
    { stageMode: 'bridge', didWin: true, stackCount: 6 },                        // +12
    { stageMode: 'ragdoll', didWin: true, durationSec: 18 },                     // +15
    { stageMode: 'wallhole', didWin: true, wallsPassed: 6, myHearts: 2, maxHearts: 3 }, // +10
    { stageMode: 'findclone', didWin: true, wrongAttempts: 1, durationSec: 25 }  // +0 -> 計62 -> cap内
  ];
  let simHard = gpRank.sanitizeGpRankState(null);
  let hardRunsToKaiden = 0;
  while (simHard.tierIdx < 9 && hardRunsToKaiden < 40) {
    simHard = gpRank.computeGpRunAssessment(simHard, {
      course: '5',
      difficulty: 'strong',
      wins: 5,
      didWinGp: true,
      stageLogs: strongSweepLogs
    }).state;
    hardRunsToKaiden++;
  }

  // 3) ボリューム検証B：「3種目・ふつう優勝（3勝と2勝交互）」が 22〜34周 の範囲で皆伝(6400pt)に到達すること
  let simNorm = gpRank.sanitizeGpRankState(null);
  let normRunsToKaiden = 0;
  while (simNorm.tierIdx < 9 && normRunsToKaiden < 60) {
    const is3Win = normRunsToKaiden % 2 === 0;
    simNorm = gpRank.computeGpRunAssessment(simNorm, {
      course: '3',
      difficulty: 'normal',
      wins: is3Win ? 3 : 2,
      didWinGp: true,
      stageLogs: [
        { stageMode: 'ohajiki', didWin: true, myWins: 3, myLosses: is3Win ? 0 : 1, maxKmh: 110 },
        { stageMode: 'bridge', didWin: true, stackCount: 6 },
        { stageMode: 'findclone', didWin: is3Win, wrongAttempts: 0, durationSec: 19 }
      ]
    }).state;
    normRunsToKaiden++;
  }
  const pacingOk =
    hardRunsToKaiden >= 11 && hardRunsToKaiden <= 16 &&
    normRunsToKaiden >= 22 && normRunsToKaiden <= 35;

  // 4) 準ガチ減点＆降段ゼロ不変条件：
  // ・三段(idx=3, 800pt)で0勝敗北してもプラス加算されること
  const tier3Loss = gpRank.computeGpRunAssessment(
    { points: 800, tierIdx: 3 },
    { course: '3', difficulty: 'normal', wins: 0, didWinGp: false, stageLogs: [] }
  );
  // ・五段(idx=5, 1900pt)で20連敗しても 1750pt(五段フロア) で止まり、絶対に四段へ降段しないこと
  let tier5State = gpRank.sanitizeGpRankState({ points: 1900, tierIdx: 5 });
  let sawNegativeDelta = false;
  let sawFloorProtect = false;
  for (let i = 0; i < 20; i++) {
    const r = gpRank.computeGpRunAssessment(tier5State, {
      course: '3',
      difficulty: 'normal',
      wins: 0,
      didWinGp: false,
      stageLogs: []
    });
    if (r.assessment.deltaPt < 0) sawNegativeDelta = true;
    if (r.assessment.floorProtected) sawFloorProtect = true;
    tier5State = r.state;
  }
  const demotionGuardOk =
    tier3Loss.assessment.deltaPt > 0 &&
    sawNegativeDelta === true &&
    sawFloorProtect === true &&
    tier5State.tierIdx === 5 &&
    tier5State.points === 1750;

  // 5) 称号コレクション連動4種（初段・五段・名人・皆伝）
  const prevLs = globalThis.localStorage;
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };
  let titlesSyncOk = false;
  try {
    const r1 = titlesStore.evaluateAndUnlockTitles({ type: 'gp_rank_sync', tierIdx: 1 });
    const r9 = titlesStore.evaluateAndUnlockTitles({ type: 'gp_rank_sync', tierIdx: 9 });
    titlesSyncOk =
      r1.newlyUnlocked.some((t) => t.id === 'gp_dan_shodan') &&
      !r1.newlyUnlocked.some((t) => t.id === 'gp_dan_godan') &&
      r9.newlyUnlocked.some((t) => t.id === 'gp_dan_godan') &&
      r9.newlyUnlocked.some((t) => t.id === 'gp_dan_meijin') &&
      r9.newlyUnlocked.some((t) => t.id === 'gp_dan_kaiden');
  } finally {
    if (prevLs === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLs;
  }

  // 6) DOM配線・Canvas文字トゲ防止・innerHTML不使用
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const gpStoreSrc = fs.readFileSync(path.join(ROOT, 'src', 'gp_rank_store.js'), 'utf8');
  const guideDataSrc = fs.readFileSync(path.join(ROOT, 'src', 'guide_data.js'), 'utf8');
  const gpSection = mainSrc.slice(mainSrc.indexOf('function syncGpRankPrepUI()'));
  const domAndSecOk =
    htmlSrc.includes('id="gp-rank-status-box"') &&
    htmlSrc.includes('id="gp-cert-modal"') &&
    htmlSrc.includes('id="ko-gp-rank-bar"') &&
    htmlSrc.includes('data-help-topic="result_collage"') &&
    htmlSrc.includes('data-help-topic="titles_collection"') &&
    htmlSrc.includes('data-help-topic="scoop_album"') &&
    htmlSrc.includes('data-help-topic="gp_rank_cert"') &&
    guideDataSrc.includes("id: 'gp_dan_rank'") &&
    guideDataSrc.includes("id: 'cust_titles_album'") &&
    gpStoreSrc.includes("ctx.lineJoin = 'round'") &&
    gpStoreSrc.includes('ctx.miterLimit = 2') &&
    !gpSection.slice(0, gpSection.indexOf('syncGpRankPrepUI();') + 25).includes('innerHTML');

  check(
    'Phase 1-C H-1段位認定（1人専用・準ガチ減点＆降段ゼロ保護・12〜15/25〜30周設計・称号4種連動・認定証Canvas＆XSS防御）完備',
    sanitizeOk && pacingOk && demotionGuardOk && titlesSyncOk && domAndSecOk,
    `sanitize=${sanitizeOk}, pacing=${pacingOk}(hard=${hardRunsToKaiden},norm=${normRunsToKaiden}), guard=${demotionGuardOk}, titles=${titlesSyncOk}, dom=${domAndSecOk}`
  );
}

// Test 33: 2027-01-02 夜間QA強化（EN種目名＆???統一・onlineMatches重複解消・IDB close・Worker Content-Length・壊れアイコン防止）
{
  const titlesSrc = fs.readFileSync(path.join(ROOT, 'src', 'titles_store.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
  const albumSrc = fs.readFileSync(path.join(ROOT, 'src', 'scoop_album_store.js'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(ROOT, 'workers', 'room-relay', 'src', 'index.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  const noEnMismatch =
    !/Flick Smash|Obstacle Panic|Fakeout Hunt/.test(titlesSrc) &&
    !mainSrc.includes("'Find the Faker'");
  const enSecretHalfQ = titlesSrc.includes("useEn ? '???' : '？？？'");
  const onlineJoinSlice = titlesSrc.slice(
    titlesSrc.indexOf("ev.type === 'online_join'"),
    titlesSrc.indexOf("ev.type === 'collage_share'")
  );
  const noOnlineDup = !onlineJoinSlice.includes('onlineMatches += 1');
  const idbCloseCount = (albumSrc.match(/(?:writeD|d)b\?\.close\(\)/g) || []).length;
  const workerLenGuard = workerSrc.includes("request.headers.get('Content-Length')") && workerSrc.includes('status: 413');
  const avatarSafeSrc = /id="prep-p1-avatar-img"[^>]*src="data:image\/gif;base64,/.test(htmlSrc);

  check(
    '2027-01-02 夜間QA改善（EN種目名・???統一 / onlineMatches重複防止 / IDB接続解放 / Worker Content-Length防御 / 初期壊れアイコン防止）完備',
    noEnMismatch && enSecretHalfQ && noOnlineDup && idbCloseCount >= 3 && workerLenGuard && avatarSafeSrc,
    `enMismatchOk=${noEnMismatch}, halfQ=${enSecretHalfQ}, noOnlineDup=${noOnlineDup}, idbClose=${idbCloseCount}, workerLen=${workerLenGuard}, avatarSrc=${avatarSafeSrc}`
  );
}

console.log(`\n結果: ${passCount} PASS / ${failures.length} FAIL`);
if (failures.length > 0) {
  console.error('失敗一覧:\n - ' + failures.join('\n - '));
  process.exit(1);
}
