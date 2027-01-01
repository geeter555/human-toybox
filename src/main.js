import gsap from 'gsap';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  getLang,
  isEn,
  setLang,
  t,
  formatPlayerDisplayName,
  translateDynamicText,
  applyDomTranslations,
  syncLanguageToggleButtons,
  onLangChange,
  GUIDE_EN_TITLES
} from './i18n.js';
import {
  preloadSounds,
  preloadBgmTrack,
  ensureBGM,
  setBgmTrack,
  setAppBackgroundAudioPaused,
  playSE,
  playJingle,
  setBgmIntensity,
  announceAction,
  speakFastBrowserVoice,
  setVoiceSubtitleListener,
  getAppSettings,
  updateAppSettings,
  resetAppSettings
} from './audio.js';
import { battleShaderFX } from './fx_shader.js';
import {
  WORK_SIZE,
  HEAD_CROP_HALF_RATIO,
  DEFAULT_BORDER_OPTS,
  loadPhotoToHighResCanvas,
  autoCutoutHuman,
  validateCutoutHasSubject,
  segmentHumanFast,
  renderConfidenceMaskToCanvas,
  segmentHighDetailAI,
  applyChromaKeyCutout,
  detectFaceRegionSmart,
  drawFaceCensorEffect,
  bakeFaceCensorToNewCanvas,
  extractFaceOvalCanvas,
  extractHurtFaceFromFile,
  composeBodyWithHurtFace,
  stampMosaicBrushOnCanvas,
  buildStickerAndStats,
  buildActionPoseSticker,
  ACTION_POSE_KEYS,
  analyzePoseStats,
  renderLiveBorderBackdrop,
  restyleExistingFighter,
  getFighterDrawable,
  getFighterCleanDrawable,
  getFighterSilhouetteDataUrl,
  generateSamplePoseCanvas,
  generateStarterFighterAsync,
  PRO_WRESTLING_PRESETS,
  sanitizeFighterQuips,
  rollRandomFighterQuips,
  loadSavedStylePrefs,
  saveStylePrefs
} from './cutout.js';
import { loadSavedDeck, saveDeck, exportDeckAsPack, parsePackFileToFighters, MAX_DECK_SIZE } from './deck_store.js';
import {
  P2PRoomManager,
  loadBlockedList,
  clearBlockedList,
  resolveRelayWsUrl,
  DEFAULT_RELAY_HTTP_URL,
  isCustomRelayOverrideAllowed
} from './p2p_online.js';
import {
  drawQrToCanvas,
  buildInviteUrl,
  copyTextToClipboard,
  buildLineShareUrl,
  buildXShareUrl,
  buildDiscordCopyBlock,
  isMobileSharePreferred
} from './share_qr.js';
import { OhajikiGame, GIMMICK_PRESETS, CHAOS_MODES, SP_SKILL_TYPES, getFighterSpProfile } from './physics_ohajiki.js';
import { preloadVictoryLottie, playVictoryLottie, stopVictoryLottie } from './victory_lottie.js';
import { KumitaisoBridgeGame } from './game_bridge.js';
import { RagdollBrawlGame, getRagdollSpProfile } from './game_ragdoll.js';
import {
  loadProfileAvatarDataUrl,
  getProfileAvatarImage,
  saveProfileAvatarDataUrl,
  clearProfileAvatar
} from './profile_avatar.js';
import {
  RAGDOLL_BUTTON_KEYS,
  RAGDOLL_LAYOUT_PRESETS,
  getDefaultRagdollLayout,
  loadRagdollLayout,
  saveRagdollLayout,
  applyRagdollLayoutToDom
} from './ragdoll_layout.js';
import { WallHoleGame } from './game_wallhole.js';
import { FindCloneGame } from './game_findclone.js';
import { PausableTimers } from './game_core.js';
import { playTitleLogoIntro, pauseTitleLogoAnim } from './logo_anim.js';
import { loadRecords, recordMatchOutcome, getLobbyRecordLabel } from './records_store.js';
import {
  getEquippedTitleId,
  setEquippedTitleId,
  getTitleBadgeText,
  getTitleRarity,
  evaluateAndUnlockTitles,
  getTitlesCatalog
} from './titles_store.js';
import {
  MAX_ALBUM_ITEMS,
  listScoops,
  getScoopCount,
  saveScoopEntry,
  deleteScoopEntry,
  dataUrlToBlob,
  createScoopFilename
} from './scoop_album_store.js';
import {
  getTierByIdx,
  recordSoloGpRun,
  getGpRankViewInfo,
  renderGpCertificate,
  buildGpCertXPostUrl
} from './gp_rank_store.js';
import {
  initAnalytics,
  trackAnalyticsEvent,
  bucketDurationSec,
  detectDeviceCategory,
  detectStandalonePwa,
  extractSafeReferrerHost
} from './analytics.js';

let matchStartedAt = 0;
let lastLaunchWasRematch = false;
let onlineGuestReady = false;
let suppressLobbyStateBroadcast = false;
const NEXT_GAME_CYCLE = ['ohajiki', 'bridge', 'ragdoll', 'wallhole', 'findclone'];

// Mario Party Style Game Definitions（全種目用ビジュアル図解SVG）
const SVG_ILLUS = {
  pullMax: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#eef9ff"/>
    <circle cx="42" cy="30" r="22" fill="rgba(255,224,71,0.22)" stroke="#ff3864" stroke-width="2" stroke-dasharray="4 3"/>
    <line x1="42" y1="30" x2="23" y2="41" stroke="#1c103b" stroke-width="4" stroke-linecap="round"/>
    <circle cx="23" cy="41" r="5.5" fill="#ff9f1c" stroke="#1c103b" stroke-width="2"/>
    <path d="M44 29 L67 16 M67 16 L59 15 M67 16 L64 23" stroke="#ff2442" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="42" cy="30" r="9.5" fill="#2ec4ff" stroke="#ffffff" stroke-width="2.5"/>
    <circle cx="42" cy="30" r="10.5" fill="none" stroke="#1c103b" stroke-width="2"/>
  </svg>`,
  bounceItem: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fffdf0"/>
    <circle cx="25" cy="24" r="11" fill="#ff5e9c" stroke="#1c103b" stroke-width="2"/>
    <polygon points="25,16 27,21 33,21 28,25 30,30 25,27 20,30 22,25 17,21 23,21" fill="#ffe047"/>
    <path d="M10 46 L23 33 L46 42 L68 18" fill="none" stroke="#00a8ff" stroke-width="3.5" stroke-dasharray="4 2" stroke-linecap="round"/>
    <rect x="52" y="28" width="20" height="20" rx="5" fill="#1fd173" stroke="#1c103b" stroke-width="2"/>
    <path d="M62 33 V43 M57 38 H67" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
  </svg>`,
  spSmash: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fff8dc"/>
    <path d="M8 31 H48" stroke="#ff9500" stroke-width="7" stroke-linecap="round" opacity="0.45"/>
    <circle cx="24" cy="31" r="10" fill="#ffe047" stroke="#1c103b" stroke-width="2.2"/>
    <text x="24" y="34" font-size="8" font-weight="900" fill="#1c103b" text-anchor="middle">SP</text>
    <polygon points="44,18 47,26 55,25 49,31 54,39 46,35 41,42 40,34 32,33 39,28" fill="#ff2442" stroke="#1c103b" stroke-width="1.6"/>
    <circle cx="67" cy="26" r="9" fill="#ff5e9c" stroke="#1c103b" stroke-width="2"/>
    <path d="M67 26 L80 14 M80 14 L73 14 M80 14 L79 21" stroke="#ff2442" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  wallRepair: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fff3f7"/>
    <rect x="6" y="10" width="22" height="10" rx="4" fill="#42d4f5" stroke="#1c103b" stroke-width="2"/>
    <rect x="56" y="10" width="22" height="10" rx="4" fill="#42d4f5" stroke="#1c103b" stroke-width="2"/>
    <circle cx="29" cy="15" r="4.5" fill="#ffe047" stroke="#1c103b" stroke-width="2"/>
    <circle cx="55" cy="15" r="4.5" fill="#ffe047" stroke="#1c103b" stroke-width="2"/>
    <path d="M42 46 L42 6 M42 6 L35 13 M42 6 L49 13" stroke="#ff2442" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="42" cy="36" r="8.5" fill="#ff5e9c" stroke="#1c103b" stroke-width="2"/>
    <rect x="47" y="42" width="32" height="13" rx="6" fill="#1c103b"/>
    <text x="63" y="51.5" font-size="8.5" font-weight="bold" fill="#2ee6b8" text-anchor="middle">5T修復</text>
  </svg>`,
  bridgeRotate: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#eef9ff"/>
    <text x="42" y="10.5" font-size="8" font-weight="900" fill="#0077ff" text-anchor="middle">15°回転</text>
    <path d="M25 32 A17 17 0 1 1 59 32" fill="none" stroke="#0088ff" stroke-width="2.8" stroke-linecap="round"/>
    <polygon points="59,36 53.5,28.5 64,28.5" fill="#0088ff"/>
    <rect x="31" y="25" width="22" height="9" rx="4" transform="rotate(-15 42 29.5)" fill="#ff9f1c" stroke="#1c103b" stroke-width="2"/>
    <path d="M12 49 H72 M12 49 L18 44.5 M12 49 L18 53.5 M72 49 L66 44.5 M72 49 L66 53.5" stroke="#ff8800" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  bridgeDrop: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fff9eb"/>
    <rect x="18" y="44" width="48" height="9" rx="4" fill="#ffd034" stroke="#1c103b" stroke-width="2"/>
    <rect x="26" y="34" width="32" height="10" rx="4" fill="#ff6ea8" stroke="#1c103b" stroke-width="2"/>
    <rect x="30" y="10" width="24" height="10" rx="4" fill="#2ec4ff" stroke="#1c103b" stroke-width="2"/>
    <path d="M42 22 V31 M42 31 L37 26 M42 31 L47 26" stroke="#ff2442" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  bridgeMinimap: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#eaf8ff"/>
    <rect x="12" y="42" width="30" height="7" rx="3" fill="#ffd034" stroke="#1c103b" stroke-width="1.8"/>
    <rect x="18" y="28" width="18" height="14" rx="3" fill="#ff6ea8" stroke="#1c103b" stroke-width="1.8"/>
    <rect x="16" y="14" width="22" height="14" rx="3" fill="#2ec4ff" stroke="#1c103b" stroke-width="1.8"/>
    <rect x="52" y="12" width="24" height="38" rx="5" fill="#ffffff" stroke="#ff2d78" stroke-width="2.4"/>
    <rect x="54" y="14" width="20" height="7" rx="2" fill="#1c103b"/>
    <rect x="58" y="41" width="12" height="4" rx="1.5" fill="#ffd034"/>
    <rect x="60" y="34" width="8" height="6" rx="1.5" fill="#ff6ea8"/>
    <rect x="59" y="27" width="10" height="6" rx="1.5" fill="#2ec4ff"/>
    <text x="64" y="19.5" font-size="5.5" font-weight="bold" fill="#ffe047" text-anchor="middle">全体図</text>
  </svg>`,
  ragJump: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#eef9ff"/>
    <rect x="12" y="46" width="60" height="9" rx="4" fill="#ffe047" stroke="#1c103b" stroke-width="2"/>
    <path d="M22 40 Q32 16 42 34" fill="none" stroke="#0088ff" stroke-width="3" stroke-dasharray="3 2"/>
    <circle cx="42" cy="26" r="7" fill="#2ec4ff" stroke="#1c103b" stroke-width="2"/>
  </svg>`,
  ragKick: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fff2f5"/>
    <line x1="12" y1="34" x2="46" y2="26" stroke="#ff2442" stroke-width="5" stroke-linecap="round"/>
    <polygon points="52,16 55,24 64,22 57,29 63,36 54,34 50,42 47,33 39,34 45,27" fill="#ffe047" stroke="#1c103b" stroke-width="1.8"/>
    <circle cx="68" cy="24" r="8" fill="#ff6ea8" stroke="#1c103b" stroke-width="2"/>
  </svg>`,
  wallHoleFit: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#eef9ff"/>
    <rect x="52" y="4" width="16" height="16" rx="3" fill="#ff5e9c" stroke="#1c103b" stroke-width="2"/>
    <rect x="52" y="40" width="16" height="16" rx="3" fill="#ff5e9c" stroke="#1c103b" stroke-width="2"/>
    <line x1="48" y1="20" x2="72" y2="20" stroke="#0088ff" stroke-width="2" stroke-dasharray="3 2"/>
    <line x1="48" y1="40" x2="72" y2="40" stroke="#0088ff" stroke-width="2" stroke-dasharray="3 2"/>
    <rect x="14" y="24" width="24" height="11" rx="4" fill="#2ec4ff" stroke="#1c103b" stroke-width="2"/>
    <path d="M40 30 H58 M58 30 L52 25 M58 30 L52 35" stroke="#1fd173" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  cloneTarget: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fffbe6"/>
    <rect x="26" y="6" width="32" height="20" rx="5" fill="#ffffff" stroke="#ff2442" stroke-width="2.2"/>
    <circle cx="42" cy="14" r="4" fill="#2ec4ff" stroke="#1c103b" stroke-width="1.5"/>
    <line x1="42" y1="18" x2="42" y2="23" stroke="#1c103b" stroke-width="2"/>
    <circle cx="18" cy="44" r="6" fill="#ff9f1c" stroke="#1c103b" stroke-width="1.8" opacity="0.6"/>
    <circle cx="42" cy="44" r="7" fill="#2ec4ff" stroke="#1c103b" stroke-width="2"/>
    <circle cx="66" cy="44" r="6" fill="#a78bfa" stroke="#1c103b" stroke-width="1.8" opacity="0.6"/>
    <circle cx="42" cy="44" r="11" fill="none" stroke="#ff2442" stroke-width="2.2" stroke-dasharray="3 2"/>
  </svg>`,
  cloneTap: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#f3f0ff"/>
    <circle cx="42" cy="28" r="14" fill="#ffe047" stroke="#1c103b" stroke-width="2.2"/>
    <circle cx="42" cy="28" r="7" fill="#2ec4ff" stroke="#1c103b" stroke-width="2"/>
    <path d="M42 6 V11 M42 45 V50 M20 28 H25 M59 28 H64" stroke="#ff2442" stroke-width="3" stroke-linecap="round"/>
    <text x="42" y="57" font-size="8.5" font-weight="900" fill="#1c103b" text-anchor="middle">本物を早押し!</text>
  </svg>`,
  gpTour: `<svg viewBox="0 0 84 60" xmlns="http://www.w3.org/2000/svg">
    <rect width="84" height="60" fill="#fffbe6"/>
    <polygon points="24,44 20,22 33,31 42,15 51,31 64,22 60,44" fill="#ffd034" stroke="#1c103b" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="42" cy="34" r="3.5" fill="#ff2442"/>
  </svg>`
};

// Mario Party Style Game Definitions（ヘルプポップアップ用・読みやすい改行＆図解構成）
const GAME_INFO = {
  ohajiki: {
    num: 'GAME 01',
    title: 'おはじきスマッシュ',
    voiceKey: 'prep_ohajiki',
    img: '/assets/cards/card_ohajiki.jpg',
    rule: '制限時間なしの場外決着ラウンドバトル！外周クッション壁を割って穴を開け、相手を落として設定勝利数（★1〜5勝）を先取せよ！壁やバンパー反射でBANK HIT!発動、20ショット経過で全壁崩壊サドンデスへ突入！',
    ruleLines: [
      '外周のクッション壁を割って穴を開け、相手を場外へ弾き落とそう！',
      '壁・バンパー・柱への反射でBANK HIT!（再加速＋威力＆SPボーナス）が炸裂！',
      '20ショット（各自10手）経過で全壁崩壊＆リング縮小のサドンデスに突入！'
    ],
    hudGuide: {
      img: '/assets/guide/hud_ohajiki.jpg',
      items: [
        ['プレイヤー情報＆勝利★／SP', '勝利★数と必殺SPゲージ％。100%で右下SPボタン発光！'],
        ['ラウンド表示', '現在のラウンド数を表示します。'],
        ['吹っ飛びダメージ％', '溜まるほど大きく吹っ飛び、場外KOを決めやすくなります。'],
        ['反射ハイライト＆危険予測', '反射先が発光！壁破壊時は「壁破壊!」、穴落下軌道は「落下キケン!」で警告！'],
        ['引っ張り＆2バウンド軌道ガイド', '元位置へ戻すとキャンセル。反射後はゴールド／2バウンド目はピンク点線！'],
        ['ランダム罠ギミック＆外周壁', '星バンパー・もち床・ルーレット・ハリセンを活用。壊れた壁は5ターン後修復。']
      ]
    },
    controls: [
      { key: '① 引っ張って発射', desc: '画面のどこをドラッグしても狙えます。<br>元の位置へ戻せばキャンセルOK！', svg: SVG_ILLUS.pullMax },
      { key: '② 反射ハイライト＆BANK HIT!', desc: '反射対象の壁・バンパー・柱が発光し、壁破壊や穴落下も事前警告！<br>反射直撃でBANK HIT!（2回反射でDOUBLE BANK!）ボーナス！', svg: SVG_ILLUS.bounceItem },
      { key: '③ 4タイプ必殺SPショット', desc: 'ゲージ100%で斜め帯カットイン発動！<br>最強能力値でメテオ・ヨロイ・反射・大回転投げに変化！', svg: SVG_ILLUS.spSmash },
      { key: '④ 壁破壊＆5ターン修復', desc: 'ヒビ割れた壁を壊すと場外穴が出現。<br>壊れた壁は5ターン後に自動修復されます。', svg: SVG_ILLUS.wallRepair }
    ],
    tips: [
      '<strong>先攻ルール：</strong>開幕は自動コイントスで決定！2ラウンド目以降は通常KO・自爆を問わず、常に直前に落ちた（負けた）側が0%復活＆先攻になります。',
      '<strong>バンクショット＆予測活用：</strong>壁・バンパーに反射させて当てるとBANK HIT!で威力＆SP大幅UP！オレンジ赤の「壁破壊!」や赤の「落下キケン!」を見て安全に狙おう！',
      '<strong>ダメージ％：</strong>勝った側のダメージ％は次ラウンドへ50%半減で引継ぎ！高％の相手を割れた穴へ弾こう！'
    ],
    ruleOptions: [
      {
        group: '勝利条件',
        items: [
          ['★1勝', '一発勝負'],
          ['★2勝', 'サクッと'],
          ['★3勝', 'おすすめ'],
          ['★4勝', 'じっくり'],
          ['★5勝', 'タイトル戦']
        ]
      },
      {
        group: 'ステージ選択',
        items: [
          ['標準土俵', '王道バランス床'],
          ['ツルツル氷の床', '超スリップ滑走'],
          ['ゴツゴツ石の床', '重摩擦・低速戦']
        ]
      },
      {
        group: 'キャラサイズ',
        items: [
          ['ミニキャラ', '極小・軽快高速'],
          ['通常サイズ', '標準バランス'],
          ['デカキャラ', '開幕から超巨大']
        ]
      },
      {
        group: '罠ギミック数',
        items: [
          ['少（5個）', '全5種からランダム5個配置'],
          ['普通（8個）', '全5種からランダム8個配置'],
          ['多（12個）', '全5種からランダム12個配置']
        ]
      }
    ],
    tip: '最初は「ふつうに遊ぶ」で即スタート！慣れてきたらステージやサイズ・罠数のカスタマイズも試してみよう！'
  },
  bridge: {
    num: 'GAME 02',
    title: 'ぐらぐらバランスタワー',
    voiceKey: 'prep_bridge',
    img: '/assets/cards/card_bridge.jpg',
    rule: '台座の上に交互にキャラを回転＆スライド投下してどこまでも高く積み上げろ！タワーが伸びると上空へカメラ追従！先に落下エリアへキャラを落とした方が負け！',
    ruleLines: [
      '台座の上へ交互にキャラを回転＆投下して、高く積み上げよう！',
      '全キャラの動きが完全に止まると次のプレイヤーへ交代します。',
      '先に1体でも下の落下エリアへ落とした方が負け！'
    ],
    hudGuide: {
      img: '/assets/guide/hud_bridge.jpg',
      items: [
        ['プレイヤーHUD＆操作中', '淡く点滅している側が現在の手番です（コイントス後に先攻確定）。'],
        ['積み上げ数・高さ＆残り時間', '現在の体数・高さ(m)と持ち時間タイマー（残り5秒は赤警告）。'],
        ['落下キャラ・重心＆着地線', '中央の丸が物理重心、水色点線が真下の着地ガイドです。'],
        ['全体図ミニマップ', 'タップで「全体固定／通常」カメラをいつでも切替できます。'],
        ['高さ目盛り＆スタンプ', '左端に2m刻みの高さ基準、左下にスタンプボタンを配置。'],
        ['投下＆15°回転ボタン', '横ドラッグで位置決め→15°回転→「キャラを投下！」で落下！']
      ]
    },
    controls: [
      { key: '① ドラッグ移動＆15°回転', desc: '画面を横ドラッグで左右に位置合わせ！<br>画面タップ・下部ボタンで15°ずつ細かく回転。', svg: SVG_ILLUS.bridgeRotate },
      { key: '② 投下ボタンで安全落下', desc: '位置が決まったら「キャラを投下！▼」で落下。<br>持ち時間（残り5秒は赤強調）に注意しよう！', svg: SVG_ILLUS.bridgeDrop },
      { key: '③ 右下の全体図ミニマップ', desc: '高く積まれて土台が見えなくなったら、右下の全体ミニマップをタップして引き表示へ切替！', svg: SVG_ILLUS.bridgeMinimap }
    ],
    tips: [
      '<strong>ポーズの噛み合わせ：</strong>大の字や四股踏みの凹凸をパズルのように引っかけると安定感アップ！',
      '<strong>先攻コイントス：</strong>試合開始時は自動コイントスで先攻が決まります。',
      '<strong>最大5体ピック＆おまかせ：</strong>選んだ1〜5体（または「おまかせ」で全キャラ）から完全ランダム（同じキャラ連続あり）で降ってくる！'
    ],
    ruleOptions: [
      {
        group: '台座ステージ選択',
        items: [
          ['標準台座', '王道バランス幅'],
          ['極細台座', 'スリル満点!'],
          ['シーソー台座', 'グラグラ傾く!']
        ]
      },
      {
        group: 'キャラサイズ',
        items: [
          ['ミニキャラ', '超高層タワー!'],
          ['通常サイズ', '標準バランス'],
          ['デカキャラ', 'すぐ大惨事!']
        ]
      },
      {
        group: '強風ハプニング',
        items: [
          ['無風', '王道バランス戦'],
          ['6体目〜強風', '後半スリルUP'],
          ['開幕から強風', '最初から嵐!']
        ]
      },
      {
        group: '1手の持ち時間',
        items: [
          ['20秒', 'スタンダード'],
          ['30秒', 'ゆったり'],
          ['無制限', 'じっくり狙う']
        ]
      }
    ],
    tip: '好きなキャラを1〜5体選ぶか「おまかせ」で全キャラ投入！大の字や四股踏みの凹凸をパズルのように噛み合わせよう！'
  },
  ragdoll: {
    num: 'GAME 03',
    title: 'ぼこすかタイマンバトル',
    voiceKey: 'prep_ragdoll',
    img: '/assets/cards/card_ragdoll.jpg',
    rule: 'スマホ横画面でド迫力のビッグキャラがぶつかるHP制2D実写格ゲー！弱（3連パンチ／長押し離し跳びアッパー）・強（2発ガード剥がしキック／長押し離し投げ）・完全持続ガード・SP必殺技の読み合いで相手の体力を0にしてK.O.せよ！',
    ruleLines: [
      '体力0でK.O.決着！穴なし地続きステージ＆ド迫力ビッグキャラの本格HP制2D格ゲー！',
      '弱（3連パンチ／長押し離し跳びアッパー）・強（キック／長押し離し投げ）・完全持続ガード・SP＆ピンチRAGEの熱戦！'
    ],
    hudGuide: {
      img: '/assets/guide/hud_ragdoll.jpg',
      items: [
        ['プレイヤー情報・HP＆SP・タイプ', '緑＝残HP／下段バー＝SPゲージ。HP25%以下でピンチRAGE発動！'],
        ['ラウンド数＆設定ボタン(⚙)', '中央にラウンド数と設定を集約。ボタン配置やサイズもここから変更OK。'],
        ['ガードボタン（長押し持続）', '弱攻撃を0ダメ完封／直前ガードでジャスト反撃／空中打ち上げ時は受身TECH!'],
        ['SP必殺ボタン', 'ゲージ100%で発光！タイプ別のド派手な必殺技が炸裂します。'],
        ['弱ボタン（3連／長押しアッパー）', '最速の3連パンチ。長押し離しで地上投げをかわす跳びアッパー！'],
        ['強ボタン（キック／長押し投げ）', 'キックは2発でガード破壊！長押し離しはガード貫通の強投げ！']
      ]
    },
    controls: [
      { key: '① 弱・強・ガード（アイコン操作＆長押し離し切替！）', desc: '🔴弱（単押し：3連パンチ／長押し離し：跳びアッパー）<br>🟠強（単押し：キック・2発でガード破壊！／長押し離し：ガード貫通投げ）<br>🔵ガード（長押し完全持続・パンチ系を0ダメ完封＆ジャストで反撃！ひび割れは2.4秒で一定速自然回復）<br>※長押しタメ中は無防備！PCは A(弱)/Q(跳びアッパー)/S(強)/E(投げ)/D(ガード)/Space(SP) で操作できます。', svg: SVG_ILLUS.ragKick },
      { key: '② 見切り発光・ピンチRAGE＆4タイプ別SP・配置カスタム', desc: '相手の構え中は勝てるボタンが金色に発光！HP25%以下でRAGEオーラ（SP獲得+35%）、満タンで「SP」ボタンが光りタイプ別必殺技が炸裂！<br>※設定画面の「配置編集」から透過丸ボタンの位置・大きさ・透過度を自由に変更できます。', svg: SVG_ILLUS.ragJump }
    ],
    tips: [
      '<strong>跳びアッパー＆空中追撃・着地狩り：</strong>弱長押し離しの跳びアッパーは地上投げを回避し、命中後は空中キック追撃（+20%）が繋がる！逆に空振り・ガードされると着地狩り（PUNISH +15%）の大ピンチ！',
      '<strong>受身ガード（TECH!）＆ガブレピヨリ：</strong>相手の攻撃で空中に浮いた時はガードで即受身（TECH!）可能！逆にガードを割られると2.5秒ピヨリスタンになるので要注意！',
      '<strong>専用技ポーズ登録（全6枠）：</strong>マイキャラデッキから「弱攻撃・強攻撃・ガード・弱タメ・強タメ・SP必殺」の実写写真を登録＆詳細編集すると、大画面やSPカットインでオリジナル技ポーズが炸裂します！'
    ],
    ruleOptions: [
      {
        group: '勝利条件（先取本数）',
        items: [
          ['1本勝負', '一撃決着!'],
          ['2本先取', 'スタンダード'],
          ['3本先取', '長期大乱闘!']
        ]
      },
      {
        group: 'ステージ（穴なし・地続き）',
        items: [
          ['標準アリーナ', '王道タイマン'],
          ['ツルツル氷', '超スリップ格闘!']
        ]
      }
    ],
    tip: '弱（3連パンチ／長押し離し跳びアッパー）・強（2発剥がしキック／長押し離し投げ）・持続ガード・SPでK.O.せよ！'
  },
  wallhole: {
    num: 'GAME 04',
    title: 'ドキドキしょうがいパニック',
    voiceKey: 'prep_wallhole',
    img: '/assets/cards/card_wallhole.jpg',
    rule: '奥から無限に迫ってくる立体カラー壁の穴（ツイン実写シルエット・地上＆天井四角穴・床貫通斜めゲート・ハードル＆サメ）を、左右ドラッグ・45°回転・画面タップジャンプで抜け続けろ！設定ライフ分のミスで水プールへドボンすると敗北の無限耐久サバイバル！',
    ruleLines: [
      '奥から無限に迫る立体3Dカベの穴を、左右ドラッグ＆45°回転＆画面タップジャンプで抜け続けろ！',
      '引っかかると水プールへ豪快にドボン！先に設定ライフ（♡）を使い切った方が負けの耐久勝負！'
    ],
    hudGuide: {
      img: '/assets/guide/hud_wallhole.jpg',
      items: [
        ['プレイヤーHUD＆残ライフ(♡)', 'ミスでプールへ落ちると♡減少。先に0になった方が負け！'],
        ['通過WALLカウンター', '何本目の障害物かを表示。5回成功ごとにスピードアップ！'],
        ['トイブロック・トンネル＆3D障害物', '実写ツインシルエット・四角穴・斜めゲート・2連ハードル・サメが出現！'],
        ['ランウェイ移動＆タップジャンプ', '横ドラッグで位置合わせ、軽くタップしてハードルやサメをジャンプ回避！'],
        ['双方向45°回転ボタン', '↺/↻で45°刻みフィット（スマホは左端「⇄」で利き手切替OK）。'],
        ['スタンプ＆設定ボタン', '右下でリアクションスタンプ、右上から設定メニューを開けます。']
      ]
    },
    controls: [
      { key: '① 左右ドラッグ＆画面タップジャンプ', desc: '画面を左右ドラッグ（PCはA/D・←→キー）で木製デッキ上を移動！<br>画面を軽くタップ（PCはW/↑/Spaceキー）でハードルやサメを飛び越えよう。', svg: SVG_ILLUS.wallHoleFit },
      { key: '② 双方向45°回転でフィット', desc: '↺左45°／右45°↻ボタン（PCはQ/E・Z/X・右クリック・ホイール）で45°刻みにピタッと回転！<br>実写シルエット壁や床貫通斜めゲートに華麗にフィットさせよう。', svg: SVG_ILLUS.bridgeRotate }
    ],
    tips: [
      '<strong>ツイン白枠シルエットを見極めろ：</strong>実写シルエット壁では1P・2Pのポーズ穴が両方とも白枠で並んで出現！自分のポーズ穴を見分けて飛び込もう！',
      '<strong>実写シルエット＆斜めゲートは45°刻み：</strong>壁の傾きも45°刻みなので、↺/↻ボタンを数回押せばピタッと一致！後ろに障害物が控える壁は透けて見えます！',
      '<strong>5回成功ごとにスピードアップ：</strong>通過成功が5回増えるごとに迫るスピードが段階アップ！ミックスは全種完全ランダム連結で毎回スリル満点！'
    ],
    ruleOptions: [
      {
        group: '出題コース',
        items: [
          ['ミックス', '実写シルエット・斜め壁・ハードル＆サメをバランスよく出題'],
          ['シルエット祭り', '出現間隔が短い高密度コース！360°＆ジャンプ穴を含むツイン実写シルエットが連発！'],
          ['ハードル＆サメ', '3連ハードル＆サメ×ハードル複合コンボが連続する高密度ジャンプ特化コース！']
        ]
      },
      {
        group: 'ライフ数（ミス許容）',
        items: [
          ['❤️1', '1回ミスで即決着の緊張サドンデス！'],
          ['❤️3', '王道バランスの耐久サバイバル'],
          ['❤️5', '後半の超高速スピードアップ域までじっくり挑戦！']
        ]
      }
    ],
    tip: '2つの白枠シルエットから自分のポーズを見極めてフィット！左右ドラッグ＆45°回転＆画面タップジャンプで突破せよ！'
  },
  findclone: {
    num: 'GAME 05',
    title: 'ぞろぞろニセモノかくれんぼ',
    voiceKey: 'prep_findclone',
    img: '/assets/cards/card_findclone.jpg',
    rule: '変装小物・色違い（白黒/金）・別キャラ乱入・半透明おばけ＆コマ回転など多彩なニセモノ大群衆の中から、中央TARGETモニターのお題と完全一致する「たった1体の本物」を早押しタップで捕まえろ！設定本数（2/3/5本）先取で勝利！',
    ruleLines: [
      '毎ラウンド2.5秒間「今回のお題はコレ!!」と全面表示された本物1体を大群衆から探そう！',
      '変装小物・白黒/金・別キャラ乱入・おばけ＆コマ回転などのニセモノを押すと1秒お手つきフリーズ！',
      '相手より先に本物をタップ捕獲すると★+1！設定本数（2/3/5本）先取で勝利！'
    ],
    hudGuide: {
      img: '/assets/guide/hud_findclone.jpg',
      items: [
        ['プレイヤーHUD＆勝利★', '本物を先に見つけると「FOUND!」＋★キラッと点灯！設定本数先取で勝利。'],
        ['中央「TARGET」お題モニター', '探すべき本物のポーズ・色・向きと経過時間を常時表示します。'],
        ['バラエティ豊かなニセモノ群衆', 'パーティ帽・サングラス・白黒/金・別キャラ・おばけ・逆さま等に騙されず本物だけをタップ！'],
        ['リアクションスタンプドック', '発見やお手つきの瞬間にポップなスタンプを飛ばして盛り上がろう！']
      ]
    },
    controls: [
      { key: '① お題ポップ＆TARGET確認', desc: 'ラウンド開始時の全面お題ポップと上部「TARGET」で、ポーズ・色・顔を素早くチェック！', svg: SVG_ILLUS.cloneTarget },
      { key: '② 本物だけをタップ捕獲', desc: '見つけたら即タップ！<br>変装や色違いなどのニセモノを押すと1秒フリーズするので注意！', svg: SVG_ILLUS.cloneTap }
    ],
    tips: [
      '<strong>変装小物＆色違いを見抜け：</strong>パーティ帽・サングラス・ヒゲの変装や、白黒/金・おばけ半透過など細かい違いを瞬時に見極めよう！',
      '<strong>出場ロスターを自由選出：</strong>バランスタワー同様に1〜5体ピックまたは「ALLおまかせ」で毎ラウンド重複なしシャッフル出題を楽しめます！'
    ],
    ruleOptions: [
      {
        group: '勝利条件（先取本数）',
        items: [
          ['2本先取', 'サクッと'],
          ['3本先取', 'スタンダード'],
          ['5本先取', '長期戦!']
        ]
      }
    ],
    tip: '変装小物（パーティ帽・サングラス等）や白黒/金の色違いに惑わされず、中央TARGETと完全一致する1体だけを早押し捕獲しよう！'
  },
  grandprix: {
    num: 'PARTY GP',
    title: 'H-1グランプリ',
    voiceKey: 'prep_gp',
    img: '/assets/cards/card_gp.jpg',
    rule: 'アクション・バランス・観察早押しの多彩なバカゲー種目を順番に連戦し、一番多く勝ったプレイヤーが総合チャンピオンに輝くパーティツアー！「厳選3種目」と「全5種目フル制覇」を選べるぞ！',
    ruleLines: [
      '多彩なパーティ種目を連続で戦い、総合チャンピオンを決めるツアー！',
      '「厳選3種目ツアー」と「全5種目フル制覇」の2コースから選べます。'
    ],
    controls: [
      { key: '① 連戦ツアー自動集計', desc: '1種目ごとに勝敗ポイントを自動集計！<br>最終戦が終わった時点で最多勝利者が総合優勝！', svg: SVG_ILLUS.gpTour }
    ],
    tips: [
      '<strong>バランス型が最強：</strong>種目ごとに有利な体型が違うため、クセの少ないバランス型キャラが総合優勝に有利！',
      '<strong>1勝の重み：</strong>得意種目を確実に押さえつつ、苦手種目でも番狂わせを狙おう！'
    ],
    ruleOptions: [
      {
        group: 'グランプリ連戦コース（全種目標準ルール固定）',
        items: [
          ['厳選3種目ツアー', 'おはじき→タワー→ニセモノかくれんぼ'],
          ['全5種目フル制覇！', '全5ゲーム通しで真の王者決定']
        ]
      },
      {
        group: 'H-1段位認定（1人プレイ専用やり込み）',
        items: [
          ['初段〜皆伝（全10段階）', '勝敗・試合内容・難易度倍率で昇段'],
          ['準ガチ降段保護', '四段以上は敗北減点あり／降段はゼロ'],
          ['認定証＆専用4称号', '認定証保存・記念館＆称号装備と連動']
        ]
      }
    ],
    tip: '種目ごとに強いポーズが違うため、どんな種目でも扱いやすいバランス型のキャラを選ぶのが総合優勝の秘訣！'
  }
};

const COMMON_CPU_DIFF_RULE_OPTION = {
  group: 'CPUのつよさ（全ゲーム共通・シングル対戦）',
  items: [
    ['よわい', 'のんびり入門'],
    ['ふつう', '白熱バランス'],
    ['つよい', 'ガチ本気AI']
  ]
};

let deck = [];
let p1Idx = 0;
let p2Idx = 1;
let editingSlot = 'p1';
let playMode = 'single';
let selectedGame = 'ohajiki';
let ohajikiTargetWins = 3;
let ohajikiGimmickDensity = 'normal';
let ohajikiTurnMode = 'turn';
let ohajikiStageTheme = 'standard'; // 'standard' | 'ice' | 'stone'
let ohajikiSizeMode = 'normal'; // 'mini' | 'normal' | 'big'
let ohajikiChaosMode = 'standard';
let ohajikiStyleTier = 'normal';
const CPU_DIFF_STORAGE_KEY = 'nb_ohajiki_cpu_diff_v1';
let ohajikiCpuDifficulty = (() => {
  try {
    const saved = localStorage.getItem(CPU_DIFF_STORAGE_KEY);
    if (saved === 'weak' || saved === 'strong') return saved;
  } catch (_) {}
  return 'normal';
})();
let gpCourseMode = '3';

// GAME 02 実写バランスタワー設定
let bridgeStageMode = 'standard'; // 'standard' | 'narrow' | 'seesaw'
const MAX_BRIDGE_PICK = 5;
let bridgePickMode = 'custom'; // 'custom'（最大5体自由ピック） | 'omakase'（デッキ全キャラランダム）
let bridgePickedIds = [];
let bridgeSizeMode = 'normal'; // 'mini' | 'normal' | 'big'

function syncBridgePickedIds() {
  const validSet = new Set(deck.map((f) => f.id));
  bridgePickedIds = bridgePickedIds.filter((id) => validSet.has(id)).slice(0, MAX_BRIDGE_PICK);
  if (bridgePickedIds.length === 0 && deck.length > 0) {
    // 初回は自作キャラを優先し、足りなければ初期キャラで最大5体まで自動ピック！
    const ordered = [
      ...deck.filter((f) => !f.starterPhotoVersion),
      ...deck.filter((f) => Boolean(f.starterPhotoVersion))
    ];
    bridgePickedIds = ordered.slice(0, MAX_BRIDGE_PICK).map((f) => f.id);
  }
}

function getBridgeActiveRoster() {
  syncBridgePickedIds();
  if (bridgePickMode === 'omakase') {
    return deck.slice();
  }
  const picked = bridgePickedIds
    .map((id) => deck.find((f) => f.id === id))
    .filter(Boolean);
  return picked.length > 0 ? picked : deck.slice(0, MAX_BRIDGE_PICK);
}
let bridgeWindMode = 'off'; // 'off' | 'late' | 'always'
let bridgeTurnSec = 20; // 20 | 30 | 0 (無制限)

// GAME 03 ぼこすかタイマンバトル設定
let ragdollTargetWins = 2; // 1 | 2 | 3
let ragdollStageMode = 'standard'; // 'standard' | 'ice'

// GAME 04 カベ穴シルエット抜け設定
let wallholeWalls = 6; // 互換用（無限耐久固定）
let wallholeSpeed = 'normal'; // 互換用（爆速水準デフォルト固定）
let wallholeCourse = 'mix'; // 'mix' | 'silhouette' | 'action'
let wallholeLives = 3; // 1 | 3 | 5

// GAME 05 ぞろぞろニセモノかくれんぼ設定
let findcloneTargetWins = 3; // 2 | 3 | 5
let findcloneCrowd = 'normal'; // 今後アップデート予定のため 'normal' 固定
let findclonePickMode = 'omakase'; // 'omakase' | 'custom'（バランスタワーと同じ選出仕様）
let findclonePickedIds = [];

function syncFindclonePickedIds() {
  const validSet = new Set(deck.map((f) => f.id));
  findclonePickedIds = findclonePickedIds.filter((id) => validSet.has(id)).slice(0, MAX_BRIDGE_PICK);
  if (findclonePickedIds.length === 0 && deck.length > 0) {
    const ordered = [
      ...deck.filter((f) => !f.starterPhotoVersion),
      ...deck.filter((f) => Boolean(f.starterPhotoVersion))
    ];
    findclonePickedIds = ordered.slice(0, MAX_BRIDGE_PICK).map((f) => f.id);
  }
}

function getFindcloneActiveRoster() {
  syncFindclonePickedIds();
  if (findclonePickMode === 'omakase') {
    return deck.slice();
  }
  const picked = findclonePickedIds
    .map((id) => deck.find((f) => f.id === id))
    .filter(Boolean);
  return picked.length > 0 ? picked : deck.slice(0, MAX_BRIDGE_PICK);
}

const SAFE_MODE_STORAGE_KEY = 'nb_streamer_safemode_v35';
let streamerSafeMode = (() => {
  try {
    // Step 1-A：初回起動時は安全デフォルトON（オンライン初回合流相手を必ずシルエット保護）
    // ユーザーが明示的にOFF('0')へ切り替えた場合のみOFFを維持
    return localStorage.getItem(SAFE_MODE_STORAGE_KEY) !== '0';
  } catch (_) {
    return true;
  }
})();

// Step 1-A：クライアント完結 AI 不適切画像（NSFW）自動ブロック（動的チャンク遅延読込で初期ロード0ms影響）
async function verifyUserPhotoSafety(source, { onStatus = null, showCutoutBanner = false } = {}) {
  try {
    if (onStatus) onStatus('端末内AIで画像の安全性を確認中...');
    const mod = await import('./nsfw_guard.js');
    const res = await mod.checkImageSafeForRegistration(source);
    if (res && res.blocked) {
      playSE('buzz', 0.88);
      const blockMsg = isEn() ? (mod.NSFW_BLOCK_MESSAGE_EN || mod.NSFW_BLOCK_MESSAGE) : mod.NSFW_BLOCK_MESSAGE;
      if (showCutoutBanner) showCutoutErrorBanner(blockMsg);
      showShareToast(blockMsg);
      return { ok: false, result: res };
    }
    return { ok: true, result: res };
  } catch (err) {
    console.warn('[verifyUserPhotoSafety]', err);
    return { ok: true, result: null };
  }
}

function setStreamerSafeMode(enabled) {
  streamerSafeMode = Boolean(enabled);
  try {
    localStorage.setItem(SAFE_MODE_STORAGE_KEY, streamerSafeMode ? '1' : '0');
  } catch (_) {}
  if (p2p?.remoteFighter && !p2p.remoteFighter._replacedWithSample) {
    if (streamerSafeMode) {
      p2p.remoteFighter._hostApprovedRealPhoto = false;
      p2p.remoteFighter.isSilhouetteMasked = true;
    } else if (!p2p.remoteFighter._hostApprovedRealPhoto) {
      p2p.remoteFighter.isSilhouetteMasked = false;
    }
  }
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  if (document.getElementById('screen-game-prep')?.classList.contains('active')) {
    renderGamePrepScreen();
  }
}

function getFighterPreviewSrcRespectingSafeMode(fighter, useHurt = false) {
  if (!fighter) return '';
  if (fighter.isSilhouetteMasked) {
    return getFighterSilhouetteDataUrl(fighter);
  }
  const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg || fighter.hurtCanvas);
  return (useHurt && hasHurt) ? (fighter.hurtDataUrl || fighter.dataUrl) : fighter.dataUrl;
}

const STREAMER_STREAK_KEY = 'nb_streamer_streak_v34';
let streamerStreakState = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(STREAMER_STREAK_KEY) || '{}');
    return {
      enabled: Boolean(raw.enabled),
      count: Math.max(0, Math.round(Number(raw.count) || 0))
    };
  } catch (_) {
    return { enabled: false, count: 0 };
  }
})();

function saveStreamerStreakState() {
  try {
    localStorage.setItem(STREAMER_STREAK_KEY, JSON.stringify(streamerStreakState));
  } catch (_) {}
}

function syncStreamerCounterUI() {
  const btn = document.getElementById('btn-toggle-streamer-counter');
  const val = document.getElementById('streamer-streak-val');
  if (btn) {
    btn.textContent = `📺 通算人斬り表示: ${streamerStreakState.enabled ? 'ON' : 'OFF'}`;
    btn.classList.toggle('active-tool', streamerStreakState.enabled);
  }
  if (val) {
    val.textContent = String(streamerStreakState.count);
  }
}

const USERNAMES_KEY = 'nb_usernames_v30';
function loadUsernames() {
  try {
    const raw = JSON.parse(localStorage.getItem(USERNAMES_KEY) || '{}');
    return {
      p1: String(raw.p1 || 'プレイヤー1').trim().slice(0, 6) || 'プレイヤー1',
      p2: String(raw.p2 || 'プレイヤー2').trim().slice(0, 6) || 'プレイヤー2'
    };
  } catch (_) {
    return { p1: 'プレイヤー1', p2: 'プレイヤー2' };
  }
}
let userNames = loadUsernames();
let lastFinishedSummary = null;

function saveUsernames() {
  userNames.p1 = String(userNames.p1 || '').trim().slice(0, 6) || 'プレイヤー1';
  userNames.p2 = String(userNames.p2 || '').trim().slice(0, 6) || 'プレイヤー2';
  try {
    localStorage.setItem(USERNAMES_KEY, JSON.stringify(userNames));
  } catch (_) {}
}

function syncUsernameInputsUI() {
  const profileIn = document.getElementById('profile-p1-username');
  const prepP1Tag = document.getElementById('prep-p1-tag');
  const prepP2In = document.getElementById('prep-p2-username');
  if (profileIn && document.activeElement !== profileIn) profileIn.value = userNames.p1;
  if (prepP1Tag) prepP1Tag.textContent = formatPlayerDisplayName(userNames.p1, t('プレイヤー1', 'Player 1'));
  if (prepP2In && document.activeElement !== prepP2In) prepP2In.value = userNames.p2;
}
const CUSTOM_STAMPS_KEY = 'nb_custom_stamps_v38';
const STAMP_ICON_CATALOG = [
  { id: 'thumb-up',    label: 'グッド',   bg: 'linear-gradient(180deg, #4cd6ff 0%, #006eff 100%)', legacy: '👍' },
  { id: 'screaming',   label: '絶叫',     bg: 'linear-gradient(180deg, #a78bfa 0%, #4338ca 100%)', legacy: '😱' },
  { id: 'fire',        label: '炎',       bg: 'linear-gradient(180deg, #ffb020 0%, #ff2442 100%)', legacy: '🔥' },
  { id: 'star-struck', label: '爆笑',     bg: 'linear-gradient(180deg, #ffe95a 0%, #ff8800 100%)', legacy: '🤣' },
  { id: 'enrage',      label: '怒り',     bg: 'linear-gradient(180deg, #ff5c8a 0%, #c80036 100%)', legacy: '💢' },
  { id: 'crown',       label: '王者',     bg: 'linear-gradient(180deg, #fff275 0%, #e08e00 100%)', legacy: '👑' },
  { id: 'explosion',   label: '爆発',     bg: 'linear-gradient(180deg, #ff8533 0%, #e0115f 100%)', legacy: '💥' },
  { id: 'lightning',   label: '電撃',     bg: 'linear-gradient(180deg, #ffe047 0%, #00a8e8 100%)', legacy: '⚡' },
  { id: 'sunglasses',  label: 'ドヤ',     bg: 'linear-gradient(180deg, #38bdf8 0%, #1e3a8a 100%)', legacy: '😎' },
  { id: 'dizzy',       label: 'クラクラ', bg: 'linear-gradient(180deg, #60a5fa 0%, #1d4ed8 100%)', legacy: '😭' },
  { id: 'prayer',      label: 'お願い',   bg: 'linear-gradient(180deg, #4ade80 0%, #059669 100%)', legacy: '🙏' },
  { id: 'party',       label: 'お祝い',   bg: 'linear-gradient(180deg, #ff70b8 0%, #c026d3 100%)', legacy: '🎉' },
  { id: 'muscle',      label: 'パワー',   bg: 'linear-gradient(180deg, #fb923c 0%, #dc2626 100%)', legacy: '💪' },
  { id: 'angry-eyes',  label: '注目',     bg: 'linear-gradient(180deg, #facc15 0%, #ea580c 100%)', legacy: '👀' },
  { id: 'skull',       label: '終了',     bg: 'linear-gradient(180deg, #7c8aa5 0%, #1e1b4b 100%)', legacy: '💀' },
  { id: 'sparkles',    label: 'キラッ',   bg: 'linear-gradient(180deg, #fde047 0%, #f472b6 100%)', legacy: '✨' }
];
const STAMP_ICON_MAP = new Map(STAMP_ICON_CATALOG.map((it) => [it.id, it]));
const STAMP_LEGACY_TO_ID = new Map(STAMP_ICON_CATALOG.map((it) => [it.legacy, it.id]));
const DEFAULT_STAMPS = [
  { icon: 'thumb-up',    text: 'ナイス!' },
  { icon: 'screaming',   text: 'やばい!' },
  { icon: 'fire',        text: 'いくぞ!' },
  { icon: 'star-struck', text: 'ワロタ!' }
];

function resolveStampIconMeta(rawIcon, fallbackId = 'thumb-up') {
  if (STAMP_ICON_MAP.has(rawIcon)) return STAMP_ICON_MAP.get(rawIcon);
  if (STAMP_LEGACY_TO_ID.has(rawIcon)) return STAMP_ICON_MAP.get(STAMP_LEGACY_TO_ID.get(rawIcon));
  return STAMP_ICON_MAP.get(fallbackId) || STAMP_ICON_CATALOG[0];
}

function createStampSvgBadge(iconId, extraClass = '') {
  const meta = resolveStampIconMeta(iconId);
  const badge = document.createElement('span');
  badge.className = `stamp-svg-badge${extraClass ? ` ${extraClass}` : ''}`;
  badge.style.setProperty('--stamp-bg', meta.bg);
  badge.title = meta.label;
  const glyph = document.createElement('i');
  glyph.className = 'stamp-svg-glyph';
  glyph.style.setProperty('--gi', `url('/assets/icons/stamps/${meta.id}.svg')`);
  glyph.setAttribute('aria-hidden', 'true');
  badge.appendChild(glyph);
  return badge;
}

function sanitizeStamps(list) {
  return DEFAULT_STAMPS.map((def, idx) => {
    const item = Array.isArray(list) ? list[idx] : null;
    const meta = resolveStampIconMeta(item?.icon, def.icon);
    const text = String(item?.text ?? def.text).trim().slice(0, 8) || def.text;
    return { icon: meta.id, text };
  });
}

let customStamps = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_STAMPS_KEY) || 'null');
    return sanitizeStamps(raw);
  } catch (_) {
    return sanitizeStamps(null);
  }
})();

function saveCustomStamps() {
  customStamps = sanitizeStamps(customStamps);
  try {
    localStorage.setItem(CUSTOM_STAMPS_KEY, JSON.stringify(customStamps));
  } catch (_) {}
}

function syncBattleStampButtonsUI() {
  const groups = document.querySelectorAll('#battle-stamp-dock, #tower-stamp-tray');
  groups.forEach((group) => {
    const btns = group.querySelectorAll('.emote-stamp-btn');
    btns.forEach((btn, idx) => {
      const st = customStamps[idx] || DEFAULT_STAMPS[idx];
      if (!st) return;
      const meta = resolveStampIconMeta(st.icon, DEFAULT_STAMPS[idx].icon);
      btn.dataset.icon = meta.id;
      btn.dataset.text = st.text;
      btn.title = st.text;
      btn.setAttribute('aria-label', st.text);
      btn.innerHTML = '';
      btn.appendChild(createStampSvgBadge(meta.id, 'stamp-badge-battle'));
    });
  });
}

function setTowerStampTrayOpen(open) {
  const wrap = document.getElementById('tower-stamp-fab-wrap');
  const tray = document.getElementById('tower-stamp-tray');
  const toggleBtn = document.getElementById('btn-tower-stamp-toggle');
  if (!wrap || !tray || !toggleBtn) return;
  const isOpen = Boolean(open);
  wrap.classList.toggle('is-open', isOpen);
  tray.classList.toggle('hidden', !isOpen);
  toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  toggleBtn.setAttribute('aria-label', isOpen ? 'スタンプを閉じる' : 'スタンプを開く');
}

function updateTowerStampFabLayout({ visible, leftPx = 8, bottomPx = 96 } = {}) {
  const wrap = document.getElementById('tower-stamp-fab-wrap');
  if (!wrap) return;
  if (!visible) {
    wrap.classList.add('hidden');
    setTowerStampTrayOpen(false);
    return;
  }
  wrap.style.left = leftPx === null ? '' : `${leftPx}px`;
  wrap.style.bottom = bottomPx === null ? '' : `${bottomPx}px`;
  wrap.classList.remove('hidden');
}

function renderStampEditorScreen() {
  const grid = document.getElementById('stamp-editor-grid');
  if (!grid) return;
  grid.innerHTML = '';

  customStamps.forEach((st, idx) => {
    const card = document.createElement('div');
    card.className = 'stamp-slot-card';

    const head = document.createElement('div');
    head.className = 'stamp-slot-head';
    const numSpan = document.createElement('span');
    numSpan.className = 'stamp-slot-num';
    numSpan.textContent = `STAMP ${idx + 1}`;
    const preview = document.createElement('span');
    preview.className = 'stamp-live-preview';
    head.appendChild(numSpan);
    head.appendChild(preview);

    const renderPreview = (iconId, txt) => {
      preview.innerHTML = '';
      preview.appendChild(createStampSvgBadge(iconId, 'stamp-badge-sm'));
      const txtEl = document.createElement('b');
      txtEl.textContent = txt;
      preview.appendChild(txtEl);
    };
    renderPreview(st.icon, st.text);

    const fields = document.createElement('div');
    fields.className = 'stamp-slot-fields stamp-slot-fields-rich';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'stamp-text-input';
    inp.maxLength = 8;
    inp.value = st.text;
    inp.placeholder = DEFAULT_STAMPS[idx].text;
    inp.setAttribute('aria-label', `スタンプ${idx + 1}の文言`);

    const picker = document.createElement('div');
    picker.className = 'stamp-icon-picker-grid';
    picker.setAttribute('role', 'radiogroup');
    picker.setAttribute('aria-label', `スタンプ${idx + 1}のアイコン選択`);

    let currentIconId = resolveStampIconMeta(st.icon, DEFAULT_STAMPS[idx].icon).id;

    const updateSlot = () => {
      customStamps[idx] = {
        icon: currentIconId,
        text: inp.value.trim().slice(0, 8) || DEFAULT_STAMPS[idx].text
      };
      renderPreview(customStamps[idx].icon, customStamps[idx].text);
      saveCustomStamps();
      syncBattleStampButtonsUI();
    };

    STAMP_ICON_CATALOG.forEach((ic) => {
      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = `stamp-icon-pick-btn${ic.id === currentIconId ? ' is-selected' : ''}`;
      optBtn.title = ic.label;
      optBtn.setAttribute('aria-label', ic.label);
      optBtn.appendChild(createStampSvgBadge(ic.id, 'stamp-badge-pick'));
      optBtn.addEventListener('click', () => {
        currentIconId = ic.id;
        picker.querySelectorAll('.stamp-icon-pick-btn').forEach((b) => b.classList.remove('is-selected'));
        optBtn.classList.add('is-selected');
        playSE('cursor', 0.72);
        updateSlot();
      });
      picker.appendChild(optBtn);
    });

    inp.addEventListener('input', updateSlot);

    fields.appendChild(inp);
    card.appendChild(head);
    card.appendChild(fields);
    card.appendChild(picker);
    grid.appendChild(card);
  });
}

let returnScreenFromCutout = 'screen-lobby';
let returnScreenFromOnline = 'screen-lobby';
let returnScreenFromDeck = 'screen-lobby';

// Style prefs (Policy A Sticker Border)
let stylePrefs = loadSavedStylePrefs();

// Deck detail screen state
let detailIdx = 0;
let showingHurtPreview = false;

// Grand Prix state
const GP_COURSES = {
  '3': ['ohajiki', 'bridge', 'findclone'],
  '5': ['ohajiki', 'bridge', 'ragdoll', 'wallhole', 'findclone']
};
const GP_STANDARD_RULES = {
  ohajikiTargetWins: 3,
  ohajikiGimmickDensity: 'normal',
  ohajikiStageTheme: 'standard',
  ohajikiSizeMode: 'normal',
  ragdollTargetWins: 2,
  ragdollStageMode: 'standard',
  bridgeStageMode: 'standard',
  bridgeSizeMode: 'normal',
  bridgeWindMode: 'off',
  bridgeTurnSec: 20,
  wallholeWalls: 6,
  wallholeSpeed: 'normal',
  wallholeCourse: 'mix',
  wallholeLives: 3,
  findcloneTargetWins: 3,
  findcloneCrowd: 'normal'
};
function getActiveGpOrder() { return GP_COURSES[gpCourseMode] || GP_COURSES['3']; }
let gpActive = false;
let gpStageIdx = 0;
let gpWins = 0;
let gpRunStageLogs = [];
let lastSoloGpAssessment = null;
let activeGame = null;
let currentMatchSeed = 123456;
let currentTurnGuidance = 'レディ…！';
let mcShoutRevertTimer = null;

// 試合中の盛り上がる瞬間だけ画面上部にポップする「暑苦しい熱血実況吹き出し」
// 文章のキリが良い位置（！・？・、・＆）でのみ自然に改行し、単語の途中割れを完全防止！
function formatHotCommentaryLines(raw) {
  let s = String(raw || '')
    .replace(/だワン！+/g, 'だァァ!!')
    .replace(/だワン/g, 'だァァ!!')
    .replace(/するワン！*/g, 'するぞォォ!!')
    .replace(/来るワン！*/g, '来るぞォォ!!')
    .replace(/いくワン！*/g, 'いくぞォォ!!')
    .replace(/ワン！？/g, 'ぞォォ!?')
    .replace(/ワン\.\.\./g, 'ァァ…!!')
    .replace(/ワン！*/g, 'ぞォォ!!')
    .trim();
  if (!s) return '';

  // 既に明示改行がある場合はそのまま尊重しつつ、各行が長すぎる場合だけ自然な句読点で分割
  const splitNaturalLine = (line) => {
    const trimmed = line.trim();
    if (trimmed.length <= 14) return trimmed;
    // 「！」や「？」の直後に文が続く場合はそこを最優先で改行
    const punctMatch = trimmed.match(/^(.+?[！？!?])(.+)$/);
    if (punctMatch && punctMatch[1].length >= 4 && punctMatch[2].length >= 3) {
      return `${punctMatch[1]}\n${splitNaturalLine(punctMatch[2])}`;
    }
    // 「、」で2分割できる場合は読点直後で改行
    const commaIdx = trimmed.indexOf('、');
    if (commaIdx >= 2 && commaIdx < trimmed.length - 3) {
      return `${trimmed.slice(0, commaIdx + 1)}\n${splitNaturalLine(trimmed.slice(commaIdx + 1))}`;
    }
    // 「＆」で連結された長文は「＆」の後で改行
    const ampIdx = trimmed.indexOf('＆');
    if (ampIdx >= 4 && ampIdx < trimmed.length - 3) {
      return `${trimmed.slice(0, ampIdx + 1)}\n${trimmed.slice(ampIdx + 1)}`;
    }
    return trimmed;
  };

  return s.split('\n').map(splitNaturalLine).join('\n');
}

function toHotBloodedShout(raw) {
  return formatHotCommentaryLines(raw);
}

function setMcDogSpeech(text, isActionShout = false) {
  const turnPill = document.getElementById('battle-turn-pill');
  const popEl = document.getElementById('hot-commentary-pop');
  const popText = document.getElementById('hot-commentary-text');

  if (isActionShout) {
    if (!popEl || !popText) return;
    const fiery = toHotBloodedShout(text);
    if (!fiery) return;
    popText.textContent = fiery;
    popEl.classList.remove('hidden');
    gsap.killTweensOf(popEl);
    gsap.fromTo(
      popEl,
      { y: -22, scale: 0.72, opacity: 0, rotation: -2.5 },
      { y: 0, scale: 1, opacity: 1, rotation: 0, duration: 0.28, ease: 'back.out(2.2)' }
    );
    if (mcShoutRevertTimer) clearTimeout(mcShoutRevertTimer);
    mcShoutRevertTimer = setTimeout(() => {
      gsap.to(popEl, {
        y: -14,
        opacity: 0,
        duration: 0.22,
        ease: 'power2.in',
        onComplete: () => {
          popEl.classList.add('hidden');
          gsap.set(popEl, { y: 0, opacity: 1, scale: 1 });
        }
      });
    }, 1850);
  } else {
    if (turnPill) {
      turnPill.textContent = String(text || 'HUMAN TOYBOX')
        .replace(/^[🎯⚡🏗️💥🧱🔍⚔️🔥✨👑]+\s*/, '')
        .replace(/だワン！*/g, '！')
        .replace(/するワン！*/g, 'しよう！')
        .replace(/ワン！*/g, '！');
    }
  }
}

setVoiceSubtitleListener((spokenText) => {
  if (document.getElementById('screen-battle')?.classList.contains('active')) {
    setMcDogSpeech(spokenText, true);
  }
});

// =========================================================
// Sound & Screen Transitions
// =========================================================
function setLobbyDogSpeech(_text) {
  // ロビーの司会犬は撤去済み（互換用no-op）
}

function syncRuleButtonsUI() {
  // カオスモードは今後アップデート予定のため、全ゲーム標準バランス固定
  ohajikiStyleTier = 'normal';
  ohajikiChaosMode = 'standard';
  findcloneCrowd = 'normal';
  const isOhajikiStd = ohajikiTargetWins === 3 && ohajikiStageTheme === 'standard' && ohajikiSizeMode === 'normal' && ohajikiGimmickDensity === 'normal';
  document.getElementById('btn-tier-normal')?.classList.toggle('active-tool', isOhajikiStd);

  const sumChip = document.getElementById('rule-summary-chip');
  if (sumChip) {
    const wStr = `★${ohajikiTargetWins}勝`;
    const stStr = ohajikiStageTheme === 'ice' ? '氷の床' : (ohajikiStageTheme === 'stone' ? '石の床' : '標準土俵');
    const sizeStr = ohajikiSizeMode === 'big' ? ' / デカキャラ' : (ohajikiSizeMode === 'mini' ? ' / ミニキャラ' : '');
    const trapCount = GIMMICK_PRESETS[ohajikiGimmickDensity]?.total || 8;
    const dStr = `罠:${trapCount}個`;
    const cpuDiffStr = playMode === 'single'
      ? ` / CPU:${ohajikiCpuDifficulty === 'weak' ? 'よわい' : (ohajikiCpuDifficulty === 'strong' ? 'つよい' : 'ふつう')}`
      : '';
    const estMin = ohajikiTargetWins <= 1
      ? '約30秒'
      : ohajikiTargetWins === 2
        ? '約1分'
        : ohajikiTargetWins === 3
          ? '約2分'
          : '約3分';
    sumChip.textContent = translateDynamicText(`${wStr} / ${stStr}${sizeStr} / ${dStr}${cpuDiffStr} / ${estMin}`);
  }

  document.querySelectorAll('.gp-course-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.gpcourse === gpCourseMode);
  });

  const winBlock = document.getElementById('win-rule-subblock');
  const winLabel = document.getElementById('win-rule-label');
  const densBlock = document.getElementById('density-rule-subblock');
  if (winBlock) winBlock.classList.remove('rule-subblock-dimmed');
  if (densBlock) densBlock.classList.remove('rule-subblock-dimmed');
  if (winLabel) winLabel.textContent = t('勝利条件（時間無制限）', 'Win Target (No Time Limit)');

  document.querySelectorAll('.win-opt-btn').forEach((b) => {
    b.classList.toggle('active-tool', Number(b.dataset.wins) === ohajikiTargetWins);
  });
  document.querySelectorAll('.density-opt-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.density === ohajikiGimmickDensity);
  });
  document.querySelectorAll('.stage-opt-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.stage === ohajikiStageTheme);
  });
  document.querySelectorAll('.bigmode-opt-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.sizemode === ohajikiSizeMode);
  });
  const cpuDiffSubblock = document.getElementById('cpu-diff-rule-subblock');
  if (cpuDiffSubblock) cpuDiffSubblock.classList.toggle('hidden', playMode !== 'single');
  document.querySelectorAll('.cpu-diff-opt-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.cpudiff === ohajikiCpuDifficulty);
  });

  // バランスタワー設定UIの同期
  const cpuDiffChipSuffix = playMode === 'single'
    ? ` / CPU:${ohajikiCpuDifficulty === 'weak' ? 'よわい' : (ohajikiCpuDifficulty === 'strong' ? 'つよい' : 'ふつう')}`
    : '';
  const bChip = document.getElementById('bridge-rule-summary-chip');
  if (bChip) {
    const stLbl = bridgeStageMode === 'narrow' ? '極細台座' : (bridgeStageMode === 'seesaw' ? 'シーソー台座' : '標準台座');
    const szLbl = bridgeSizeMode === 'mini' ? 'ミニキャラ' : (bridgeSizeMode === 'big' ? 'デカキャラ' : '通常サイズ');
    const windLbl = bridgeWindMode === 'always' ? '風:常時' : (bridgeWindMode === 'off' ? '無風' : '風:6体目〜');
    const timeLbl = bridgeTurnSec > 0 ? `${bridgeTurnSec}秒` : '無制限';
    bChip.textContent = translateDynamicText(`${stLbl} / ${szLbl} / ${windLbl} / ${timeLbl}${cpuDiffChipSuffix}`);
  }
  const isBridgeStd = bridgeStageMode === 'standard' && bridgeSizeMode === 'normal' && bridgeWindMode === 'off' && bridgeTurnSec === 20;
  document.getElementById('btn-bridge-reset-std')?.classList.toggle('active-tool', isBridgeStd);
  document.querySelectorAll('.bridge-stage-opt').forEach((b) => b.classList.toggle('active-tool', b.dataset.bstage === bridgeStageMode));
  document.querySelectorAll('.bridge-size-opt').forEach((b) => b.classList.toggle('active-tool', b.dataset.bsize === bridgeSizeMode));
  document.querySelectorAll('.bridge-wind-opt').forEach((b) => b.classList.toggle('active-tool', b.dataset.bwind === bridgeWindMode));
  document.querySelectorAll('.bridge-time-opt').forEach((b) => b.classList.toggle('active-tool', Number(b.dataset.btime) === bridgeTurnSec));

  const rChip = document.getElementById('ragdoll-rule-summary-chip');
  if (rChip) {
    const rStLbl = ragdollStageMode === 'ice' ? 'ツルツル氷' : '標準アリーナ';
    rChip.textContent = translateDynamicText(`${ragdollTargetWins}本先取 / ${rStLbl}${cpuDiffChipSuffix}`);
  }
  const isRagStd = ragdollTargetWins === 2 && ragdollStageMode === 'standard';
  document.getElementById('btn-ragdoll-reset-std')?.classList.toggle('active-tool', isRagStd);
  document.querySelectorAll('.rag-wins-opt').forEach((b) => b.classList.toggle('active-tool', Number(b.dataset.rwins) === ragdollTargetWins));
  document.querySelectorAll('.rag-stage-opt').forEach((b) => b.classList.toggle('active-tool', b.dataset.rstage === ragdollStageMode));

  const whChip = document.getElementById('wallhole-rule-summary-chip');
  if (whChip) {
    const courseLbl = wallholeCourse === 'silhouette'
      ? 'シルエット祭り'
      : (wallholeCourse === 'action' ? 'ハードル＆サメ' : 'ミックス');
    const livesLbl = wallholeLives === 1 ? '❤️1' : (wallholeLives === 5 ? '❤️5' : '❤️3');
    whChip.textContent = translateDynamicText(`${courseLbl} / ${livesLbl}${cpuDiffChipSuffix}`);
  }
  const isWhStd = wallholeCourse === 'mix' && wallholeLives === 3;
  document.getElementById('btn-wallhole-reset-std')?.classList.toggle('active-tool', isWhStd);
  document.querySelectorAll('.wh-course-opt').forEach((b) => b.classList.toggle('active-tool', b.dataset.whcourse === wallholeCourse));
  document.querySelectorAll('.wh-lives-opt').forEach((b) => b.classList.toggle('active-tool', Number(b.dataset.whlives) === wallholeLives));

  const fcChip = document.getElementById('findclone-rule-summary-chip');
  if (fcChip) {
    fcChip.textContent = translateDynamicText(`${findcloneTargetWins}本先取${cpuDiffChipSuffix}`);
  }
  document.getElementById('btn-findclone-reset-std')?.classList.toggle('active-tool', findcloneTargetWins === 3);
  document.querySelectorAll('.fc-wins-opt').forEach((b) => b.classList.toggle('active-tool', Number(b.dataset.fcwins) === findcloneTargetWins));

  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  syncOnlineRoleControlsUI();
  if (!suppressLobbyStateBroadcast && isOnlineHost()) {
    broadcastHostLobbyState();
  }
}

function isOnlineHost() {
  return Boolean(playMode === 'multi' && p2p?.isOnline() && p2p.role === 'host');
}

function isOnlineGuest() {
  return Boolean(playMode === 'multi' && p2p?.isOnline() && p2p.role === 'guest');
}

function isLiveOnlineSession() {
  return Boolean(playMode === 'multi' && p2p?.isOnline());
}

let suppressDisconnectBattleRedirect = false;

function buildCurrentLobbyStatePayload(screenHint = null, extra = null) {
  const activeScreen = screenHint || (
    document.getElementById('screen-game-prep')?.classList.contains('active')
      ? 'prep'
      : document.getElementById('screen-online')?.classList.contains('active')
        ? 'online'
        : 'lobby'
  );
  return {
    screen: activeScreen,
    selectedGame,
    ohajikiTargetWins,
    ohajikiGimmickDensity,
    ohajikiStageTheme,
    ohajikiSizeMode,
    gpCourseMode,
    ragdollTargetWins,
    ragdollStageMode,
    bridgeStageMode,
    bridgeSizeMode,
    bridgeWindMode,
    bridgeTurnSec,
    wallholeWalls,
    wallholeCourse,
    wallholeLives,
    findcloneTargetWins,
    ...(extra && typeof extra === 'object' ? extra : {})
  };
}

function broadcastHostLobbyState(screenHint = null, extra = null) {
  if (!isOnlineHost()) return;
  p2p.sendLobbyState(buildCurrentLobbyStatePayload(screenHint, extra));
}

const GUEST_LOCKED_RULE_SELECTOR = [
  '#btn-tier-normal',
  '.gp-course-btn',
  '.win-opt-btn',
  '.density-opt-btn',
  '.stage-opt-btn',
  '.bigmode-opt-btn',
  '#btn-bridge-reset-std',
  '.bridge-stage-opt',
  '.bridge-size-opt',
  '.bridge-wind-opt',
  '.bridge-time-opt',
  '#btn-ragdoll-reset-std',
  '.rag-wins-opt',
  '.rag-stage-opt',
  '#btn-wallhole-reset-std',
  '.wh-course-opt',
  '.wh-lives-opt',
  '#btn-findclone-reset-std',
  '.fc-wins-opt'
].join(', ');

function syncOnlineRoleControlsUI() {
  const guest = isOnlineGuest();
  const host = isOnlineHost();
  const rulePanel = document.querySelector('#screen-game-prep .mp-rule-panel');
  const readonlyBanner = document.getElementById('prep-rule-readonly-banner');
  const readyPill = document.getElementById('prep-online-ready-pill');
  const launchBtn = document.getElementById('btn-launch-match');
  const launchTxt = document.getElementById('btn-launch-match-txt');
  const mobBtn = document.getElementById('btn-launch-match-mobile');
  const mobTxt = document.getElementById('btn-launch-match-mobile-txt');
  const lobbyGrid = document.querySelector('.lobby-games-grid');

  if (rulePanel) {
    rulePanel.classList.toggle('is-guest-readonly', guest);
    rulePanel.querySelectorAll(GUEST_LOCKED_RULE_SELECTOR).forEach((btn) => {
      btn.disabled = guest;
    });
  }
  if (readonlyBanner) {
    readonlyBanner.classList.toggle('hidden', !guest);
    readonlyBanner.textContent = t(
      'ホスト（1P）が種目・ルールを設定中（閲覧専用）',
      'Host (1P) controls game & rules (View Only)'
    );
  }
  if (lobbyGrid) {
    lobbyGrid.classList.toggle('is-guest-locked', guest);
  }

  if (readyPill) {
    if (host) {
      readyPill.classList.remove('hidden');
      readyPill.classList.toggle('is-ready', onlineGuestReady);
      readyPill.textContent = onlineGuestReady
        ? t('相手（2P）が準備OK!! いつでもバトル開始できます', 'Opponent (2P) is READY!! Start anytime!')
        : t('相手（2P）がキャラ選択中…（このまま開始もOK）', 'Opponent (2P) is picking a fighter... (You can start anytime)');
    } else if (guest) {
      readyPill.classList.remove('hidden');
      readyPill.classList.toggle('is-ready', onlineGuestReady);
      readyPill.textContent = onlineGuestReady
        ? t('準備OK!! ホスト（1P）の開始を待っています…', 'READY!! Waiting for Host (1P) to start...')
        : t('キャラを選んで「準備OK！」を押してホストを待とう', 'Pick your fighter and tap READY! for the Host');
    } else {
      readyPill.classList.add('hidden');
      readyPill.classList.remove('is-ready');
    }
  }

  const syncLaunchBtn = (btn, txtEl, isMobile) => {
    if (!btn || !txtEl) return;
    if (playMode === 'multi' && !p2p.isOnline()) {
      btn.classList.remove('btn-green');
      btn.classList.add('btn-orange');
      txtEl.textContent = t('オンラインルームで合流する', 'Open Online Room');
    } else if (guest) {
      btn.classList.toggle('btn-green', onlineGuestReady);
      btn.classList.toggle('btn-orange', !onlineGuestReady);
      txtEl.textContent = onlineGuestReady
        ? t('準備OK!!（解除する）', 'READY!! (Cancel)')
        : t('準備OK！にする', 'READY!');
    } else {
      btn.classList.remove('btn-green');
      btn.classList.add('btn-orange');
      txtEl.textContent = isMobile
        ? t('この設定でバトル開始！', 'START BATTLE!')
        : t('バトル開始！', 'START BATTLE!');
    }
  };
  syncLaunchBtn(launchBtn, launchTxt, false);
  syncLaunchBtn(mobBtn, mobTxt, true);

  const koWaitNote = document.getElementById('ko-guest-wait-note');
  if (koWaitNote) {
    koWaitNote.textContent = t('ホスト（1P）の次の操作を待っています…', 'Waiting for Host (1P)...');
    koWaitNote.classList.toggle('hidden', !guest);
  }
}

function applyRemoteLobbyState(st) {
  if (!st || typeof st !== 'object' || !isOnlineGuest()) return;
  const prevGame = selectedGame;
  if (st.selectedGame && GAME_INFO[st.selectedGame]) {
    selectedGame = st.selectedGame;
  }
  if (st.ohajikiTargetWins) ohajikiTargetWins = Math.max(1, Math.min(5, Number(st.ohajikiTargetWins) || 3));
  if (st.ohajikiGimmickDensity && GIMMICK_PRESETS[st.ohajikiGimmickDensity]) ohajikiGimmickDensity = st.ohajikiGimmickDensity;
  if (st.ohajikiStageTheme) ohajikiStageTheme = (st.ohajikiStageTheme === 'ice' || st.ohajikiStageTheme === 'stone') ? st.ohajikiStageTheme : 'standard';
  if (st.ohajikiSizeMode) ohajikiSizeMode = (st.ohajikiSizeMode === 'mini' || st.ohajikiSizeMode === 'big') ? st.ohajikiSizeMode : 'normal';
  if (st.gpCourseMode === '3' || st.gpCourseMode === '5') gpCourseMode = st.gpCourseMode;
  if (st.ragdollTargetWins) ragdollTargetWins = Math.max(1, Math.min(3, Number(st.ragdollTargetWins) || 2));
  if (st.ragdollStageMode) ragdollStageMode = st.ragdollStageMode === 'ice' ? 'ice' : 'standard';
  if (st.bridgeStageMode) bridgeStageMode = ['narrow', 'seesaw'].includes(st.bridgeStageMode) ? st.bridgeStageMode : 'standard';
  if (st.bridgeSizeMode) bridgeSizeMode = ['mini', 'big'].includes(st.bridgeSizeMode) ? st.bridgeSizeMode : 'normal';
  if (st.bridgeWindMode) bridgeWindMode = ['late', 'always'].includes(st.bridgeWindMode) ? st.bridgeWindMode : 'off';
  if (st.bridgeTurnSec !== undefined) bridgeTurnSec = [0, 20, 30].includes(Number(st.bridgeTurnSec)) ? Number(st.bridgeTurnSec) : 20;
  if (st.wallholeWalls) wallholeWalls = Math.max(4, Math.min(8, Number(st.wallholeWalls) || 6));
  if (st.wallholeCourse) wallholeCourse = ['silhouette', 'action'].includes(st.wallholeCourse) ? st.wallholeCourse : 'mix';
  if (st.wallholeLives) wallholeLives = [1, 3, 5].includes(Number(st.wallholeLives)) ? Number(st.wallholeLives) : 3;
  if (st.findcloneTargetWins) findcloneTargetWins = Math.max(2, Math.min(5, Number(st.findcloneTargetWins) || 3));

  if (prevGame !== selectedGame && onlineGuestReady) {
    onlineGuestReady = false;
    p2p.sendGuestReady(false);
  }

  suppressLobbyStateBroadcast = true;
  try {
    const inBattleScreen = Boolean(document.getElementById('screen-battle')?.classList.contains('active'));
    const inPassiveScreen =
      document.getElementById('screen-lobby')?.classList.contains('active') ||
      document.getElementById('screen-online')?.classList.contains('active') ||
      document.getElementById('screen-game-prep')?.classList.contains('active');
    if (st.screen === 'prep' && inBattleScreen) {
      exitBattleToPrep({ fromHostSync: true });
      if (st.abortedMidMatch) {
        playSE('cancel', 0.72);
        showShareToast(t('ホスト（1P）が試合を中止し、準備画面へ戻りました', 'Host (1P) ended the match and returned to Prep.'));
      }
    } else if (st.screen === 'prep' && inPassiveScreen) {
      if (!document.getElementById('screen-game-prep')?.classList.contains('active')) {
        showScreen('screen-game-prep');
      }
      renderGamePrepScreen();
    } else if (document.getElementById('screen-game-prep')?.classList.contains('active')) {
      renderGamePrepScreen();
    } else {
      syncRuleButtonsUI();
    }
  } finally {
    suppressLobbyStateBroadcast = false;
  }
}

function syncSettingsModalUI() {
  const st = getAppSettings();

  const muteBtn = document.getElementById('btn-settings-mute');
  if (muteBtn) {
    muteBtn.textContent = st.masterMuted ? t('ミュート中', 'Muted') : t('サウンド ON', 'Sound ON');
    muteBtn.classList.toggle('active-tool', !st.masterMuted);
    muteBtn.classList.toggle('danger-pill', st.masterMuted);
  }
  syncLanguageToggleButtons();
  syncBattleQuitControlsUI();

  const setVolSlider = (sliderId, valId, val) => {
    const sl = document.getElementById(sliderId);
    const vl = document.getElementById(valId);
    const pct = Math.max(0, Math.min(100, Number(val) || 0));
    if (sl) {
      sl.value = String(pct);
      sl.style.setProperty('--slider-pct', `${pct}%`);
    }
    if (vl) vl.textContent = `${pct}%`;
  };
  setVolSlider('slider-bgm-vol', 'val-bgm-vol', st.bgmVolume);
  setVolSlider('slider-se-vol', 'val-se-vol', st.seVolume);

  const shakeBtn = document.getElementById('btn-settings-shake');
  if (shakeBtn) {
    shakeBtn.textContent = st.screenShake ? 'ON' : 'OFF';
    shakeBtn.classList.toggle('active-tool', st.screenShake);
  }
  const flashBtn = document.getElementById('btn-settings-reduce-flash');
  if (flashBtn) {
    flashBtn.textContent = st.reduceFlash ? 'ON' : 'OFF';
    flashBtn.classList.toggle('active-tool', Boolean(st.reduceFlash));
  }
  const cbBtn = document.getElementById('btn-settings-colorblind');
  if (cbBtn) {
    cbBtn.textContent = st.colorblindAssist ? 'ON' : 'OFF';
    cbBtn.classList.toggle('active-tool', Boolean(st.colorblindAssist));
  }
  document.body.classList.toggle('reduce-flash-mode', Boolean(st.reduceFlash));
  syncSafeModeUI();
}

function syncSafeModeUI() {
  const onlineBtn = document.getElementById('btn-toggle-safe-mode');
  const setBtn = document.getElementById('btn-settings-safemode');
  if (onlineBtn) {
    onlineBtn.textContent = streamerSafeMode
      ? t('セーフモード: ON (保護中)', 'Safe Mode: ON (Protected)')
      : t('セーフモード: OFF', 'Safe Mode: OFF');
    onlineBtn.classList.toggle('active-tool', streamerSafeMode);
  }
  if (setBtn) {
    setBtn.textContent = streamerSafeMode ? 'ON' : 'OFF';
    setBtn.classList.toggle('active-tool', streamerSafeMode);
  }
  const blkCountEl = document.getElementById('blocked-count-label');
  if (blkCountEl) {
    blkCountEl.textContent = String(loadBlockedList().length);
  }

  const rf = p2p?.remoteFighter;
  const appBar = document.getElementById('safe-approval-bar');
  const noteEl = document.getElementById('remote-safe-status-note');
  const peekThumb = document.getElementById('safe-peek-thumb');
  if (appBar) {
    const isMaskedNow = Boolean(rf && rf.isSilhouetteMasked);
    appBar.classList.toggle('hidden', !isMaskedNow);
    if (!isMaskedNow && peekThumb) peekThumb.classList.add('hidden');
    if (noteEl && rf) {
      noteEl.textContent = isMaskedNow
        ? t(
          '🛡️ セーフモード保護中：現在は安全な「？シルエット」で表示中です（このまま対戦も可能！）',
          '🛡️ Safe Mode ON: opponent shown as safe silhouette (you can battle as-is!)'
        )
        : p2p.role === 'guest'
          ? t(
            'オンライン合流完了！ホスト（1P）が種目・ルールを選びます。準備画面でキャラを選んで待とう！',
            'Connected! Host (1P) picks game & rules — choose your fighter and tap READY!'
          )
          : t(
            'オンライン合流完了！ロビーまたは準備画面から種目・ルールを選んでスタートできます',
            'Connected! Pick any game & rules from Lobby or Prep to start together!'
          );
    }
  }
  if (rf) {
    applyFighterPreview(rf, document.getElementById('remote-fighter-img'));
  }
}

function triggerPokeBounceAndBubble(wrapEl, bubbleEl, fighter) {
  if (!wrapEl || !fighter) return null;
  playSE('pop', 0.72);
  gsap.fromTo(wrapEl, { y: 0, scaleX: 1.18, scaleY: 0.82 }, { y: -14, scaleX: 0.94, scaleY: 1.08, duration: 0.16, yoyo: true, repeat: 1, ease: 'power2.out', onComplete: () => gsap.set(wrapEl, { y: 0, scaleX: 1, scaleY: 1 }) });
  const q = sanitizeFighterQuips(fighter.quips, 0);
  const lines = [q.attack, q.hit, q.fall].filter(Boolean);
  const picked = lines[Math.floor(Math.random() * lines.length)] || 'よろしく！';
  const msg = `${q.icon}「${picked}」`;
  if (bubbleEl) {
    bubbleEl.textContent = msg;
    bubbleEl.classList.remove('hidden');
    gsap.fromTo(bubbleEl, { scale: 0.5, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.22, ease: 'back.out(1.8)' });
    clearTimeout(bubbleEl._hideTimer);
    bubbleEl._hideTimer = setTimeout(() => bubbleEl.classList.add('hidden'), 1900);
  }
  return { picked, icon: q.icon };
}

function updateToyboxWaitingRoomUI() {
  const f1 = getP1Fighter();
  const p1Img = document.getElementById('toybox-p1-img');
  const p1Lbl = document.getElementById('toybox-p1-label');
  if (p1Img) {
    if (f1) applyFighterPreview(f1, p1Img);
    else p1Img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'/%3E";
  }
  const p1Disp = formatPlayerDisplayName(userNames.p1, t('プレイヤー1', 'Player 1'));
  if (p1Lbl) p1Lbl.textContent = t(`${userNames.p1}（タップでつつく！）`, `${p1Disp} (Tap to poke!)`);
  const p1TitleEl = document.getElementById('toybox-p1-title');
  if (p1TitleEl) {
    const myTitleId = getEquippedTitleId();
    const myTitleTxt = getTitleBadgeText(myTitleId);
    p1TitleEl.textContent = myTitleTxt;
    p1TitleEl.dataset.rarity = myTitleId ? getTitleRarity(myTitleId) : 'bronze';
    p1TitleEl.classList.toggle('hidden', !myTitleTxt);
  }

  const p2Actor = document.getElementById('toybox-p2-actor');
  const p2Img = document.getElementById('toybox-p2-img');
  const p2Lbl = document.getElementById('toybox-p2-label');
  const p2TitleEl = document.getElementById('toybox-p2-title');
  if (p2p?.isOnline() && p2p.remoteFighter) {
    p2Actor?.classList.remove('is-waiting');
    applyFighterPreview(p2p.remoteFighter, p2Img);
    if (p2Lbl) {
      p2Lbl.textContent = p2p.remoteFighter.isSilhouetteMasked
        ? t(`${p2p.remotePlayerName}（？シルエット保護中）`, `${p2p.remotePlayerName} (Protected "?")`)
        : `${p2p.remotePlayerName} (${p2p.remoteFighter.title})`;
    }
    if (p2TitleEl) {
      const rTitleId = p2p.remoteFighter.isSilhouetteMasked ? '' : (p2p.remoteTitleId || '');
      const rTitleTxt = rTitleId ? getTitleBadgeText(rTitleId) : '';
      p2TitleEl.textContent = rTitleTxt;
      p2TitleEl.dataset.rarity = rTitleId ? getTitleRarity(rTitleId) : 'bronze';
      p2TitleEl.classList.toggle('hidden', !rTitleTxt);
    }
  } else {
    p2Actor?.classList.add('is-waiting');
    if (p2Img) p2Img.src = '/assets/ui/mc_referee.png';
    if (p2Lbl) p2Lbl.textContent = t('友達の合流を待機中...', 'Waiting for a friend...');
    if (p2TitleEl) {
      p2TitleEl.textContent = '';
      p2TitleEl.classList.add('hidden');
    }
  }
}

function closeAllAccordions(root = document) {
  root?.querySelectorAll?.('details').forEach((d) => {
    d.open = false;
  });
}

function resetModalScroll(modalEl) {
  if (!modalEl) return;
  const resetNow = () => {
    modalEl.scrollTop = 0;
    modalEl.querySelectorAll('.share-modal-card, .ctx-help-body, .help-accordion-list, .guide-v16-scroll').forEach((el) => {
      el.scrollTop = 0;
    });
  };
  resetNow();
  requestAnimationFrame(resetNow);
}

function isBattleBlockingModalOpen() {
  if (!document.body.classList.contains('in-battle-mode')) return false;
  const ids = [
    'settings-modal',
    'ragdoll-layout-editor-modal',
    'quit-match-confirm-modal',
    'context-help-modal',
    'guide-modal'
  ];
  return ids.some((id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
}

let battleModalPaused = false;
let battleModalPausedAt = 0;
let appBackgroundPaused = false;
let activeBattleStageMode = null;
let activeFinishTimeline = null;

function syncBattleQuitControlsUI() {
  const quitBtnSpan = document.querySelector('#btn-settings-quit-match span');
  const confirmMsgEl = document.querySelector('#quit-match-confirm-modal .quit-confirm-msg');
  if (isOnlineGuest()) {
    if (quitBtnSpan) quitBtnSpan.textContent = t('ルームから退出する', 'Leave Online Room');
    if (confirmMsgEl) confirmMsgEl.textContent = t('対戦を抜けて、オンラインルームから退出しますか？', 'Leave the match and exit the online room?');
  } else if (isOnlineHost()) {
    if (quitBtnSpan) quitBtnSpan.textContent = t('試合を中止する', 'Abort Match');
    if (confirmMsgEl) confirmMsgEl.textContent = t('試合を中止して、2人とも準備画面に戻りますか？', 'End the match and return both players to Prep?');
  } else {
    if (quitBtnSpan) quitBtnSpan.textContent = t('試合を中止する', 'Quit Match');
    if (confirmMsgEl) confirmMsgEl.textContent = t('試合を中止して準備画面に戻りますか？', 'Quit match and return to prep screen?');
  }
}

function syncBattlePauseState() {
  // オンライン対戦中は相手画面との同期ズレ防止のためローカル一時停止を行わず裏で進行継続する
  const shouldPause = !isLiveOnlineSession() && (
    isBattleBlockingModalOpen() ||
    (appBackgroundPaused && document.body.classList.contains('in-battle-mode'))
  );
  if (shouldPause === battleModalPaused) {
    activeGame?.setPaused?.(shouldPause);
    return;
  }
  const now = performance.now();
  battleModalPaused = shouldPause;
  if (shouldPause) {
    battleModalPausedAt = now;
    readyPausableTimers.pause(now);
    const cutin = document.getElementById('ready-cutin');
    if (cutin) gsap.getTweensOf(cutin).forEach((tw) => tw.pause());
    if (activeFinishTimeline) activeFinishTimeline.pause();
    activeGame?.setPaused?.(true);
  } else {
    const delta = Math.max(0, now - (battleModalPausedAt || now));
    if (matchStartedAt > 0) matchStartedAt += delta;
    readyPausableTimers.resume(now);
    const cutin = document.getElementById('ready-cutin');
    if (cutin) gsap.getTweensOf(cutin).forEach((tw) => tw.resume());
    if (activeFinishTimeline) activeFinishTimeline.resume();
    activeGame?.setPaused?.(false);
  }
}

let settingsSnapshotBeforeOpen = null;

function closeSettingsModal(commit = false) {
  if (!commit && settingsSnapshotBeforeOpen) {
    const snap = settingsSnapshotBeforeOpen;
    settingsSnapshotBeforeOpen = null;
    updateAppSettings(snap.app);
    if (streamerSafeMode !== snap.safeMode) {
      setStreamerSafeMode(snap.safeMode);
    }
    if (snap.lang && getLang() !== snap.lang) {
      setLang(snap.lang);
    }
    syncSettingsModalUI();
  } else {
    settingsSnapshotBeforeOpen = null;
  }
  document.getElementById('settings-modal')?.classList.add('hidden');
  syncBattlePauseState();
}

function openSettingsModal() {
  ensureBGM();
  settingsSnapshotBeforeOpen = {
    app: getAppSettings(),
    safeMode: Boolean(streamerSafeMode),
    lang: getLang()
  };
  syncSettingsModalUI();
  syncBattleQuitControlsUI();
  syncUsernameInputsUI();
  const modal = document.getElementById('settings-modal');
  closeAllAccordions(modal);
  // 戦闘画面から設定を開いた時だけ「試合を中止する」ボタン＆「この種目の操作・コツ」カードを表示！
  const inBattle = document.body.classList.contains('in-battle-mode');
  const inPrep = Boolean(document.getElementById('screen-game-prep')?.classList.contains('active'));
  const effectiveGame = (inBattle && activeBattleStageMode) ? activeBattleStageMode : selectedGame;
  const quitWrap = document.getElementById('settings-battle-quit-wrap');
  if (quitWrap) quitWrap.classList.toggle('hidden', !inBattle);
  // 「タイマン乱闘 ボタン配置」はタイマン乱闘の準備画面／対戦画面（GP第3戦含む）の設定にだけ表示！
  const ragLayoutRow = document.getElementById('settings-ragdoll-layout-row');
  if (ragLayoutRow) {
    const showRagdollLayout = effectiveGame === 'ragdoll' && (inBattle || inPrep);
    ragLayoutRow.classList.toggle('hidden', !showRagdollLayout);
  }
  const tipCard = document.getElementById('settings-battle-tip-card');
  if (tipCard) {
    tipCard.classList.toggle('hidden', !inBattle);
    if (inBattle) {
      const curInfo = GAME_INFO[effectiveGame] || GAME_INFO.ohajiki;
      const tNum = document.getElementById('sbt-game-num');
      const tTitle = document.getElementById('sbt-game-title');
      const tTip = document.getElementById('sbt-game-tip');
      if (tNum) tNum.textContent = curInfo.num || 'GAME';
      if (tTitle) tTitle.textContent = translateDynamicText(curInfo.title || 'HUMAN TOYBOX');
      if (tTip) tTip.textContent = translateDynamicText(curInfo.tip || curInfo.rule || '');
    }
  }
  // タイトル画面・バトル画面以外から設定を開いた時だけ一番下に「タイトルへ戻る」を表示！（バトル中は非表示）
  const titleBackWrap = document.getElementById('settings-title-back-wrap');
  if (titleBackWrap) {
    const inTitle = document.body.classList.contains('in-title-mode');
    titleBackWrap.classList.toggle('hidden', inTitle || inBattle);
  }
  modal.classList.remove('hidden');
  resetModalScroll(modal);
  syncBattlePauseState();
}

function showScreen(id) {
  closeAllAccordions(document);
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  const target = document.getElementById(id);
  target.classList.add('active');
  document.body.classList.toggle('in-title-mode', id === 'screen-title');
  document.body.classList.toggle('in-battle-mode', id === 'screen-battle');
  if (id !== 'screen-battle') {
    document.body.classList.remove('ohajiki-battle-active');
    document.body.classList.remove('bridge-battle-active');
    document.body.classList.remove('ragdoll-battle-active');
    document.body.classList.remove('wallhole-battle-active');
    document.body.classList.remove('findclone-battle-active');
  }
  window.scrollTo(0, 0);
  target?.querySelectorAll('.prep-deck-grid').forEach((el) => { el.scrollTop = 0; });
  gsap.fromTo(
    target,
    { opacity: 0 },
    { opacity: 1, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity' }
  );

  if (id === 'screen-title') {
    playTitleLogoIntro();
    setBgmTrack('title');
  } else {
    pauseTitleLogoAnim();
    if (id !== 'screen-battle') {
      setBgmTrack('lobby');
    }
  }
  if (id === 'screen-lobby') {
    trackAnalyticsEvent('lobby_enter', { lang: getLang() });
  } else if (id === 'screen-cutout') {
    trackAnalyticsEvent('cutout_open', { lang: getLang() });
  }
}

const BIG_CONFIRM_IDS = new Set([
  'btn-enter-lobby',
  'btn-guide-start-now',
  'btn-launch-match',
  'btn-launch-match-mobile',
  'btn-rematch',
  'btn-next-gp',
  'btn-save-fighter',
  'btn-save-result-card',
  'btn-photo-editor-done',
  'btn-player-crop-save',
  'btn-rag-layout-save',
  'btn-create-room',
  'btn-title-room-share',
  'btn-lobby-oneclick-room'
]);

const CANCEL_BTN_IDS = new Set([
  'btn-back-title',
  'btn-prep-back',
  'btn-deck-back',
  'btn-deck-return-game',
  'btn-stamps-back',
  'btn-player-profile-back',
  'btn-clear-player-avatar',
  'btn-close-cutout',
  'btn-photo-editor-cancel',
  'btn-close-online',
  'btn-settings-quit-match',
  'btn-confirm-quit-no',
  'btn-back-prep',
  'btn-close-share-modal',
  'btn-close-settings-modal',
  'btn-close-guide-modal',
  'btn-close-customize-modal',
  'btn-close-ctx-help',
  'btn-close-whatis-modal',
  'btn-close-ragdoll-layout',
  'btn-close-hurt-choice',
  'btn-close-rename-modal',
  'btn-cancel-rename-modal',
  'btn-close-deck-customize',
  'btn-close-deck-confirm',
  'btn-deck-confirm-cancel',
  'btn-hurt-clear-deck',
  'btn-close-deck-replace',
  'btn-deck-replace-cancel'
]);

// click側で専用SE(confirm/confirm_big/buzz等)を1回だけ鳴らすボタンはpointerdown側のSEを抑止して二重鳴りを完全防止
const SELF_SE_BTN_IDS = new Set([
  'btn-detail-rename',
  'btn-profile-save-username',
  'btn-deck-save',
  'btn-deck-revert',
  'btn-detail-delete',
  'btn-deck-confirm-ok',
  'btn-deck-replace-confirm',
  'btn-deck-replace-fill-only',
  'btn-terms-consent-accept',
  'btn-terms-consent-cancel',
  'btn-close-terms-consent'
]);

function attachSpringButtons() {
  document.querySelectorAll('.img-btn, .mini-pill, .lobby-game-card, .playmode-tab, .slot-tab, .shape-btn, .angle-btn, .bg-swatch, .share-type-tab').forEach((btn) => {
    btn.addEventListener('pointerdown', () => {
      if (btn.disabled) return;
      const id = btn.id || '';
      if ((id === 'btn-launch-match' || id === 'btn-launch-match-mobile' || id === 'btn-next-gp') && battleLaunchAnimating) return;
      if (id === 'btn-enter-lobby' && isTitleTransitionPlaying) return;
      if (!SELF_SE_BTN_IDS.has(id)) {
        if (BIG_CONFIRM_IDS.has(id)) {
          playSE('confirm_big', 0.88);
        } else if (CANCEL_BTN_IDS.has(id)) {
          playSE('cancel', 0.86);
        } else if (
          btn.classList.contains('playmode-tab') ||
          btn.classList.contains('win-opt-btn') ||
          btn.classList.contains('density-opt-btn') ||
          btn.classList.contains('turnmode-opt-btn') ||
          btn.classList.contains('happening-opt-btn') ||
          btn.classList.contains('chaos-opt-btn') ||
          btn.classList.contains('quip-preset-btn') ||
          btn.classList.contains('face-censor-btn') ||
          btn.classList.contains('slot-tab') ||
          btn.classList.contains('shape-btn') ||
          btn.classList.contains('angle-btn') ||
          btn.classList.contains('bg-swatch') ||
          btn.classList.contains('share-type-tab')
        ) {
          playSE('cursor', 0.78);
        } else {
          playSE('pop', 0.76);
        }
      }
      gsap.fromTo(btn, { scale: 0.94 }, { scale: 1, duration: 0.38, ease: 'elastic.out(1.2, 0.45)' });
    });
  });
}

function applyFighterPreview(fighter, targetEl, useHurt = false) {
  if (!fighter || !targetEl) return;
  const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg || fighter.hurtCanvas);
  const wantHurt = Boolean(useHurt && hasHurt);
  const url = getFighterPreviewSrcRespectingSafeMode(fighter, wantHurt);

  if (targetEl.tagName === 'IMG') {
    if (url) {
      targetEl.classList.remove('is-loading-preview');
      if (targetEl.getAttribute('src') !== url) {
        targetEl.setAttribute('src', url);
      }
    }
    return;
  }

  // Fallback if a <canvas> is ever passed
  const ctx = targetEl.getContext?.('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, targetEl.width, targetEl.height);
  const drawable = getFighterDrawable(fighter, wantHurt);
  if (drawable) {
    if (drawable.tagName === 'IMG' && !drawable.complete) {
      drawable.addEventListener('load', () => {
        ctx.clearRect(0, 0, targetEl.width, targetEl.height);
        ctx.drawImage(drawable, 0, 0, targetEl.width, targetEl.height);
      }, { once: true });
    } else {
      ctx.drawImage(drawable, 0, 0, targetEl.width, targetEl.height);
    }
  }
}

function getP1Fighter() {
  return deck[p1Idx] || deck[0];
}

function getP2Fighter() {
  if (playMode === 'multi' && p2p.isOnline()) return p2p.remoteFighter;
  if (deck[p2Idx]) return deck[p2Idx];
  return deck[(p1Idx + 1) % deck.length] || deck[0];
}

// =========================================================
// P2P Online Room Manager
// =========================================================
let toastTimer = null;
function showShareToast(msg) {
  const el = document.getElementById('share-toast');
  if (!el) return;
  el.textContent = translateDynamicText(String(msg || ''));
  el.classList.remove('hidden');
  gsap.fromTo(el, { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.22, ease: 'power2.out' });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// Phase 2 で Cloudflare Worker URL (VITE_RELAY_WS_URL または ?relay=) が設定されると自動解禁！
const ONLINE_COMING_SOON = !resolveRelayWsUrl();

function showOnlineComingSoonToast() {
  showShareToast(t(
    'オンライン中継サーバーへ接続できません。時間をおいてお試しください。',
    'Online relay server is currently unavailable. Please try again later.'
  ));
}

function syncOnlineShareLabels() {
  if (ONLINE_COMING_SOON) {
    const lobbyShareTxt = document.getElementById('lobby-oneclick-room-txt');
    if (lobbyShareTxt) lobbyShareTxt.textContent = t('オンライン対戦（準備中）', 'Online Match (Soon)');
    const prepInviteBtn = document.getElementById('btn-prep-quick-invite');
    if (prepInviteBtn) {
      prepInviteBtn.classList.add('is-coming-soon');
      const sp = prepInviteBtn.querySelector('span');
      if (sp) sp.textContent = t('オンライン対戦（準備中）', 'Online Match (Soon)');
      else prepInviteBtn.textContent = t('オンライン対戦（準備中）', 'Online Match (Soon)');
    }
    const statusEl = document.getElementById('multi-room-status');
    if (statusEl) statusEl.textContent = t('オンライン対戦は準備中です（シングルCPU戦をお楽しみください）', 'Online mode is coming soon (Enjoy Solo CPU battles!)');
    return;
  }
  document.getElementById('btn-open-online-modal')?.classList.remove('hidden');
  document.getElementById('btn-lobby-oneclick-room')?.classList.remove('is-coming-soon');
  document.getElementById('btn-prep-quick-invite')?.classList.remove('is-coming-soon');
  const code = p2p.roomCode;
  const onlineTxt = code
    ? t(`ルーム ${code} 管理`, `Room ${code}`)
    : t('4桁番号入力 / 設定', '4-Digit Room');
  document.getElementById('online-room-btn-txt').textContent = onlineTxt;

  const lobbyShareTxt = document.getElementById('lobby-oneclick-room-txt');
  if (lobbyShareTxt) {
    lobbyShareTxt.textContent = code
      ? t(`ルーム【${code}】招待リンクを送る`, `Share Room [${code}] Invite`)
      : t('ワンボタンでルーム招待を送る！', '1-Tap Room Invite!');
  }

  const prepInviteBtn = document.getElementById('btn-prep-quick-invite');
  if (prepInviteBtn) {
    prepInviteBtn.textContent = code
      ? t(`ルーム【${code}】招待を送る`, `Share Room [${code}] Invite`)
      : t('この遊びに友達を招待', 'Invite Friend to Play');
  }

  const card = document.getElementById('active-room-share-card');
  if (card) {
    card.classList.toggle('hidden', !code);
    if (code) {
      document.getElementById('online-active-code').textContent = code;
      const rUrl = buildInviteUrl(code, selectedGame);
      document.getElementById('online-invite-url-input').value = rUrl;
    }
  }
}

const p2p = new P2PRoomManager({
  onStatus: (msg) => {
    document.getElementById('p2p-status-box').textContent = msg;
    syncOnlineShareLabels();
    document.getElementById('multi-room-status').textContent = p2p.isOnline()
      ? (p2p.role === 'guest'
        ? t(
          `オンライン合流完了！（ルーム ${p2p.roomCode} / ホスト1Pが種目を選択します）`,
          `Connected! (Room ${p2p.roomCode} / Host 1P picks the game)`
        )
        : t(
          `オンライン合流完了！（ルーム ${p2p.roomCode} / 相手: ${p2p.remoteFighter?.title || '接続済'}）`,
          `Connected! (Room ${p2p.roomCode} / Rival: ${p2p.remoteFighter?.title || 'Online'})`
        ))
      : p2p.roomCode
        ? t(
          `ルーム【${p2p.roomCode}】待機中！招待リンクを友達に送ろう`,
          `Waiting in Room [${p2p.roomCode}]! Share the invite link!`
        )
        : t(
          'ワンタップ招待リンクや4桁番号で離れた友達とオンライン対戦！',
          'Battle friends online with a 1-tap invite link or 4-digit room!'
        );
  },
  onRoomCodeReady: () => {
    syncOnlineShareLabels();
  },
  onRemoteFighter: (rf, rName) => {
    rf.isSilhouetteMasked = streamerSafeMode;
    rf._hostApprovedRealPhoto = !streamerSafeMode;
    document.getElementById('remote-fighter-box').classList.remove('hidden');
    applyFighterPreview(rf, document.getElementById('remote-fighter-img'));
    const dispName = rName || p2p.remotePlayerName || t('ゲスト2P', 'Guest 2P');
    document.getElementById('remote-fighter-name').textContent = t(`${dispName}（${rf.title}）`, `${dispName} (${rf.title})`);
    document.getElementById('btn-steal-fighter').style.display = rf.allowShare !== false ? 'inline-block' : 'none';
    document.getElementById('multi-room-status').textContent = t(
      `オンライン合流完了！（相手: ${dispName} / ${rf.title}）`,
      `Connected! (Opponent: ${dispName} / ${rf.title})`
    );
    onlineGuestReady = false;
    document.getElementById('share-modal').classList.add('hidden');
    trackAnalyticsEvent('online_room_action', { action: 'matched', lang: getLang() });
    const onlineTitleRes = evaluateAndUnlockTitles({ type: 'online_join' });
    notifyNewTitles(onlineTitleRes.newlyUnlocked);
    syncTitlesSummaryBadges();
    syncSafeModeUI();
    updateToyboxWaitingRoomUI();
    playSE('confirm_big', 0.85);
    showShareToast(
      streamerSafeMode
        ? t(`${dispName}が合流！（初回シルエット保護により？表示中）`, `${dispName} joined! (Protected as "?" silhouette)`)
        : t(`${dispName}（${rf.title}）がルームに合流しました！`, `${dispName} (${rf.title}) joined the room!`)
    );
    renderGamePrepScreen();
    if (isOnlineHost()) {
      broadcastHostLobbyState();
    }
  },
  onRemoteLobbyState: (st) => {
    applyRemoteLobbyState(st);
  },
  onRemoteGuestReady: (ready) => {
    onlineGuestReady = Boolean(ready);
    syncOnlineRoleControlsUI();
    if (onlineGuestReady) {
      playSE('pop', 0.78);
      showShareToast(t('相手（2P）が準備OKになりました！', 'Opponent (2P) is READY!'));
    }
  },
  onRemotePoke: (text, icon) => {
    const p2Act = document.getElementById('toybox-p2-actor');
    const p2Bub = document.getElementById('toybox-p2-bubble');
    if (p2Act && p2Bub) {
      playSE('pop', 0.68);
      gsap.fromTo(p2Act, { y: 0 }, { y: -14, duration: 0.16, yoyo: true, repeat: 1 });
      p2Bub.textContent = `${icon || '🔥'}「${text || 'よろしく！'}」`;
      p2Bub.classList.remove('hidden');
      clearTimeout(p2Bub._hideTimer);
      p2Bub._hideTimer = setTimeout(() => p2Bub.classList.add('hidden'), 2000);
    }
  },
  onRemoteNameChanged: () => {
    updateToyboxWaitingRoomUI();
    if (document.getElementById('screen-game-prep').classList.contains('active')) {
      renderGamePrepScreen();
    }
  },
  onRemoteStartMatch: (mode, remoteWins, remoteSeed, remoteDensity, _remoteTurnMode, _remoteHappeningOn = false, remoteChaosMode = 'standard', remoteGpCourse = '3', remoteStageTheme = 'standard', remoteSizeMode = 'normal', extraRules = null) => {
    try { stopSelfieCameraStream?.(); } catch (_) {}
    [
      'share-modal', 'settings-modal', 'guide-modal', 'context-help-modal',
      'ragdoll-layout-editor-modal', 'quit-match-confirm-modal', 'customize-modal',
      'what-is-game-modal', 'selfie-timer-modal',
      'hurt-choice-modal', 'deck-rename-modal', 'deck-customize-modal', 'deck-confirm-modal', 'deck-replace-modal'
    ].forEach((mid) => document.getElementById(mid)?.classList.add('hidden'));
    playMode = 'multi';
    selectedGame = mode;
    const isGpPayload = mode === 'grandprix' || Boolean(extraRules?.isGrandPrix);
    if (!isGpPayload) {
      if (remoteWins) ohajikiTargetWins = Math.max(1, Math.min(5, Number(remoteWins) || 3));
      if (remoteDensity && GIMMICK_PRESETS[remoteDensity]) ohajikiGimmickDensity = remoteDensity;
      ohajikiTurnMode = 'turn';
      ohajikiStageTheme = (remoteStageTheme === 'ice' || remoteStageTheme === 'stone') ? remoteStageTheme : 'standard';
      ohajikiSizeMode = (remoteSizeMode === 'mini' || remoteSizeMode === 'big')
        ? remoteSizeMode
        : (remoteSizeMode === true ? 'big' : 'normal');
      ohajikiChaosMode = 'standard';
      ohajikiStyleTier = 'normal';
    }
    if (remoteGpCourse === '3' || remoteGpCourse === '5') gpCourseMode = remoteGpCourse;
    if (!isGpPayload && extraRules && typeof extraRules === 'object') {
      if (extraRules.ragdollTargetWins) ragdollTargetWins = Math.max(1, Math.min(3, Number(extraRules.ragdollTargetWins) || 2));
      if (extraRules.ragdollStageMode) ragdollStageMode = extraRules.ragdollStageMode === 'ice' ? 'ice' : 'standard';
      if (extraRules.bridgeStageMode) bridgeStageMode = ['narrow', 'seesaw'].includes(extraRules.bridgeStageMode) ? extraRules.bridgeStageMode : 'standard';
      if (extraRules.bridgeSizeMode) bridgeSizeMode = ['mini', 'big'].includes(extraRules.bridgeSizeMode) ? extraRules.bridgeSizeMode : 'normal';
      if (extraRules.bridgeWindMode) bridgeWindMode = ['late', 'always'].includes(extraRules.bridgeWindMode) ? extraRules.bridgeWindMode : 'off';
      if (extraRules.bridgeTurnSec !== undefined) bridgeTurnSec = [0, 20, 30].includes(Number(extraRules.bridgeTurnSec)) ? Number(extraRules.bridgeTurnSec) : 20;
      if (extraRules.wallholeWalls) wallholeWalls = Math.max(4, Math.min(8, Number(extraRules.wallholeWalls) || 6));
      if (extraRules.wallholeSpeed) wallholeSpeed = 'normal';
      if (extraRules.wallholeCourse) wallholeCourse = ['silhouette', 'action'].includes(extraRules.wallholeCourse) ? extraRules.wallholeCourse : 'mix';
      if (extraRules.wallholeLives) wallholeLives = [1, 3, 5].includes(Number(extraRules.wallholeLives)) ? Number(extraRules.wallholeLives) : 3;
      if (extraRules.findcloneTargetWins) findcloneTargetWins = Math.max(2, Math.min(5, Number(extraRules.findcloneTargetWins) || 3));
      findcloneCrowd = 'normal';
    }
    if (remoteSeed) currentMatchSeed = Number(remoteSeed) || 123456;
    onlineGuestReady = false;
    suppressLobbyStateBroadcast = true;
    try { syncRuleButtonsUI(); } finally { suppressLobbyStateBroadcast = false; }
    startModeOrGP(mode, true, currentMatchSeed);
  },
  onDisconnected: () => {
    onlineGuestReady = false;
    document.getElementById('remote-fighter-box').classList.add('hidden');
    syncOnlineShareLabels();
    syncOnlineRoleControlsUI();
    if (!suppressDisconnectBattleRedirect && playMode === 'multi' && document.getElementById('screen-battle')?.classList.contains('active')) {
      teardownActiveBattleSession();
      if (p2p.role === 'host' && p2p.roomCode) {
        updateToyboxWaitingRoomUI();
        syncSafeModeUI();
        showScreen('screen-online');
        playSE('cancel', 0.75);
        showShareToast(t('相手（2P）がルームから退出したため、待機ルームへ戻りました', 'Opponent (2P) left the room. Returned to waiting room.'));
      } else {
        p2p.disconnect(true);
        syncOnlineShareLabels();
        syncOnlineRoleControlsUI();
        updateToyboxWaitingRoomUI();
        syncSafeModeUI();
        showScreen('screen-online');
        playSE('cancel', 0.75);
        showShareToast(t('相手との通信が切断されたため、対戦を終了しました', 'Opponent disconnected. Match ended.'));
      }
      return;
    }
    renderGamePrepScreen();
  }
});

// =========================================================
// ① タイトル画面 & ② ロビー画面
// =========================================================
document.querySelectorAll('.settings-gear-btn').forEach((btn) => {
  btn.addEventListener('click', openSettingsModal);
});

document.getElementById('btn-close-settings-modal').addEventListener('click', () => {
  closeSettingsModal(false);
});
document.getElementById('btn-settings-done').addEventListener('click', () => {
  closeSettingsModal(true);
  showShareToast(t('設定を保存しました！', 'Settings saved!'));
});
document.getElementById('settings-modal').addEventListener('click', (e) => {
  if (e.target.id === 'settings-modal') {
    closeSettingsModal(false);
  }
});

document.getElementById('btn-settings-mute').addEventListener('click', () => {
  const cur = getAppSettings();
  updateAppSettings({ masterMuted: !cur.masterMuted });
  syncSettingsModalUI();
});

document.getElementById('slider-bgm-vol').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  updateAppSettings({ bgmVolume: v, ...(v > 0 ? { masterMuted: false } : {}) });
  syncSettingsModalUI();
});

let lastSePreviewAt = 0;
document.getElementById('slider-se-vol').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  updateAppSettings({ seVolume: v, ...(v > 0 ? { masterMuted: false } : {}) });
  syncSettingsModalUI();
  const now = performance.now();
  if (v > 0 && now - lastSePreviewAt > 160) {
    lastSePreviewAt = now;
    playSE('pop', 0.85);
  }
});

document.getElementById('btn-test-se')?.addEventListener('click', () => {
  playSE('hit_heavy', 0.95);
});

document.getElementById('btn-settings-shake').addEventListener('click', () => {
  const cur = getAppSettings();
  updateAppSettings({ screenShake: !cur.screenShake });
  syncSettingsModalUI();
});

document.getElementById('btn-settings-reduce-flash')?.addEventListener('click', () => {
  const cur = getAppSettings();
  updateAppSettings({ reduceFlash: !cur.reduceFlash });
  syncSettingsModalUI();
});

document.getElementById('btn-settings-colorblind')?.addEventListener('click', () => {
  const cur = getAppSettings();
  updateAppSettings({ colorblindAssist: !cur.colorblindAssist });
  syncSettingsModalUI();
});


document.getElementById('btn-tier-normal')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  // 「ふつうに遊ぶ」を押すたびに標準仕様ルール（★3勝 / 標準土俵 / 通常サイズ / 罠8個）へリセット！
  ohajikiStyleTier = 'normal';
  ohajikiChaosMode = 'standard';
  ohajikiTargetWins = 3;
  ohajikiStageTheme = 'standard';
  ohajikiSizeMode = 'normal';
  ohajikiGimmickDensity = 'normal';
  ohajikiTurnMode = 'turn';
  syncRuleButtonsUI();
});

document.querySelectorAll('.gp-course-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    gpCourseMode = btn.dataset.gpcourse === '5' ? '5' : '3';
    syncRuleButtonsUI();
  });
});

document.getElementById('btn-toggle-safe-mode')?.addEventListener('click', () => {
  setStreamerSafeMode(!streamerSafeMode);
  showShareToast(streamerSafeMode ? t('初回シルエット保護をONにしました', 'First-Join Silhouette Protection ON') : t('初回シルエット保護をOFFにしました', 'First-Join Silhouette Protection OFF'));
});
document.getElementById('btn-settings-safemode').addEventListener('click', () => {
  setStreamerSafeMode(!streamerSafeMode);
});
document.getElementById('btn-clear-blocklist').addEventListener('click', () => {
  clearBlockedList();
  syncSafeModeUI();
  showShareToast('ブロック済みリストをすべて解除しました');
});

document.getElementById('btn-peek-remote-photo').addEventListener('click', () => {
  const rf = p2p.remoteFighter;
  const thumb = document.getElementById('safe-peek-thumb');
  if (!rf || !thumb) return;
  thumb.src = rf.dataUrl;
  thumb.classList.toggle('hidden');
});

document.getElementById('btn-approve-remote-photo').addEventListener('click', () => {
  const rf = p2p.remoteFighter;
  if (!rf) return;
  rf.isSilhouetteMasked = false;
  rf._hostApprovedRealPhoto = true;
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  renderGamePrepScreen();
  showShareToast(t('✅ 相手の実写画像の表示を解禁しました！', '✅ Opponent photo revealed!'));
});

document.getElementById('btn-force-sample-remote').addEventListener('click', async () => {
  if (!p2p.remoteFighter) return;
  const sample = await generateStarterFighterAsync(1);
  sample.title = '健全サンプルキャラ';
  sample._replacedWithSample = true;
  sample.isSilhouetteMasked = false;
  p2p.remoteFighter = sample;
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  renderGamePrepScreen();
  showShareToast(t('🔄 相手キャラの見た目を健全な初期サンプルキャラに差し替えました！', '🔄 Replaced opponent appearance with a starter sample!'));
});

document.getElementById('toybox-p1-actor').addEventListener('click', () => {
  const f1 = getP1Fighter();
  const res = triggerPokeBounceAndBubble(
    document.getElementById('toybox-p1-actor'),
    document.getElementById('toybox-p1-bubble'),
    f1
  );
  if (res && p2p.isOnline()) {
    p2p.sendLobbyPoke(res.picked, res.icon);
  }
});
document.getElementById('toybox-p2-actor').addEventListener('click', () => {
  if (p2p.isOnline() && p2p.remoteFighter) {
    triggerPokeBounceAndBubble(
      document.getElementById('toybox-p2-actor'),
      document.getElementById('toybox-p2-bubble'),
      p2p.remoteFighter
    );
  } else {
    showShareToast('招待リンクを友達に送ると、ここに相手が飛び込んできます！');
  }
});

document.getElementById('prep-poke-p1').addEventListener('click', (e) => {
  e.stopPropagation();
  triggerPokeBounceAndBubble(
    document.getElementById('prep-poke-p1'),
    document.getElementById('prep-bubble-p1'),
    getP1Fighter()
  );
});
document.getElementById('prep-poke-p2').addEventListener('click', (e) => {
  e.stopPropagation();
  triggerPokeBounceAndBubble(
    document.getElementById('prep-poke-p2'),
    document.getElementById('prep-bubble-p2'),
    getP2Fighter()
  );
});

let selfieStream = null;
let selfieFacingMode = 'user';
let selectedCameraDeviceId = '';
let selfieMirrorOn = true;
let selfieTimerId = null;

function syncSelfieMirrorUI() {
  const video = document.getElementById('selfie-live-video');
  const btn = document.getElementById('btn-toggle-mirror-cam');
  const shouldMirror = selfieMirrorOn && selfieFacingMode !== 'environment';
  if (video) video.classList.toggle('no-mirror', !shouldMirror);
  if (btn) {
    btn.textContent = shouldMirror ? 'ON' : 'OFF';
    btn.classList.toggle('active-tool', shouldMirror);
  }
}

async function refreshCameraDeviceDropdown() {
  const sel = document.getElementById('selfie-camera-select');
  if (!sel || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput');
    if (cams.length === 0) return;
    const activeTrack = selfieStream?.getVideoTracks?.()[0];
    const activeId = selectedCameraDeviceId || activeTrack?.getSettings?.()?.deviceId || '';

    sel.innerHTML = '';
    cams.forEach((cam, idx) => {
      const opt = document.createElement('option');
      opt.value = cam.deviceId;
      opt.textContent = cam.label || `カメラ ${idx + 1}（Webカメラ / 仮想カメラ）`;
      if (cam.deviceId && cam.deviceId === activeId) opt.selected = true;
      sel.appendChild(opt);
    });
  } catch (_) {}
}

let selfieCapturePurpose = 'body'; // 'body' | 'hurt-cutout' | 'hurt-deck'

function triggerNativeCameraFallback(purpose) {
  if (purpose === 'hurt-cutout' || purpose === 'hurt-deck') {
    const hCam = document.getElementById('hurt-camera-input');
    if (hCam) {
      hCam.dataset.purpose = purpose;
      hCam.value = '';
      hCam.click();
      return;
    }
  }
  const bCam = document.getElementById('camera-input');
  if (bCam) {
    bCam.dataset.purpose = purpose || 'body';
    bCam.value = '';
    bCam.click();
  }
}

// =========================================================
// 初回1回限り：画像追加・オンライン対戦の利用規約スマート同意ゲート
// （初期4体での0秒シングルプレイは一切阻害せず、画像/オンライン利用開始時のみ1度だけ確認）
// =========================================================
const TERMS_CONSENT_STORAGE_KEY = 'htb_terms_consent_v1';
let termsConsentMemoryFlag = false;
let pendingTermsConsentAction = null;

function hasAcceptedTermsConsent() {
  if (termsConsentMemoryFlag) return true;
  try {
    if (localStorage.getItem(TERMS_CONSENT_STORAGE_KEY) === '1') {
      termsConsentMemoryFlag = true;
      return true;
    }
  } catch (_) {}
  return false;
}

function markTermsConsentAccepted() {
  termsConsentMemoryFlag = true;
  try {
    localStorage.setItem(TERMS_CONSENT_STORAGE_KEY, '1');
  } catch (_) {}
}

function closeTermsConsentModal({ clearPending = true } = {}) {
  if (clearPending) pendingTermsConsentAction = null;
  document.getElementById('terms-consent-modal')?.classList.add('hidden');
}

function requireTermsConsent(actionFn) {
  if (hasAcceptedTermsConsent()) {
    actionFn?.();
    return true;
  }
  pendingTermsConsentAction = typeof actionFn === 'function' ? actionFn : null;
  const modal = document.getElementById('terms-consent-modal');
  if (!modal) {
    markTermsConsentAccepted();
    actionFn?.();
    return true;
  }
  applyDomTranslations(modal);
  playSE('pop', 0.72);
  modal.classList.remove('hidden');
  return false;
}

document.getElementById('btn-terms-consent-accept')?.addEventListener('click', () => {
  const nextFn = pendingTermsConsentAction;
  pendingTermsConsentAction = null;
  markTermsConsentAccepted();
  closeTermsConsentModal({ clearPending: false });
  playSE('confirm', 0.85);
  // iOS Safari / Android Chrome の input[type=file].click() ユーザー操作信頼性を保つため同期実行
  if (nextFn) nextFn();
});
document.getElementById('btn-terms-consent-cancel')?.addEventListener('click', () => {
  playSE('cancel', 0.7);
  closeTermsConsentModal();
});
document.getElementById('btn-close-terms-consent')?.addEventListener('click', () => {
  playSE('cancel', 0.7);
  closeTermsConsentModal();
});
document.getElementById('terms-consent-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'terms-consent-modal') {
    playSE('cancel', 0.7);
    closeTermsConsentModal();
  }
});

// 全画像・キャラパック選択 input[type=file] をキャプチャ段階で一括保護
[
  'photo-input',
  'camera-input',
  'hurt-photo-input',
  'hurt-camera-input',
  'deck-body-photo-input',
  'deck-hurt-face-input',
  'deck-act-file-punch',
  'deck-act-file-kick',
  'deck-act-file-guard',
  'deck-act-file-upper',
  'deck-act-file-throw',
  'deck-act-file-sp',
  'player-avatar-file-input',
  'pack-import-input'
].forEach((inputId) => {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.addEventListener('click', (e) => {
    if (hasAcceptedTermsConsent()) return;
    e.preventDefault();
    e.stopPropagation();
    requireTermsConsent(() => {
      el.click();
    });
  }, true);
});

async function openLiveCameraModal(purpose = 'body') {
  if (!hasAcceptedTermsConsent()) {
    requireTermsConsent(() => {
      openLiveCameraModal(purpose);
    });
    return;
  }
  selfieCapturePurpose = purpose;
  const isHurt = purpose === 'hurt-cutout' || purpose === 'hurt-deck';
  const isAct = typeof purpose === 'string' && purpose.startsWith('act-deck:');
  const titleEl = document.getElementById('selfie-modal-title');
  if (titleEl) {
    if (isHurt) {
      titleEl.textContent = '変顔を撮影';
    } else if (isAct) {
      const ak = purpose.split(':')[1];
      titleEl.textContent = `【${ACTION_POSE_LABELS[ak] || ak}】技ポーズを撮影`;
    } else {
      titleEl.textContent = '全身を撮影';
    }
  }
  document.getElementById('selfie-bust-hint')?.classList.toggle('hidden', !isHurt);
  if (isHurt) {
    selectedCameraDeviceId = '';
    selfieFacingMode = 'user';
    selfieMirrorOn = true;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    triggerNativeCameraFallback(purpose);
    return;
  }
  document.getElementById('selfie-timer-modal').classList.remove('hidden');
  await startSelfieCameraStream();
}

function captureCurrentSelfieFrame() {
  const flashEl = document.getElementById('selfie-shutter-flash');
  const video = document.getElementById('selfie-live-video');
  const purpose = selfieCapturePurpose;

  playSE('confirm_big', 0.95);
  if (flashEl) {
    flashEl.classList.remove('hidden');
    gsap.fromTo(flashEl, { opacity: 1 }, { opacity: 0, duration: 0.35, onComplete: () => flashEl.classList.add('hidden') });
  }

  const vw = video?.videoWidth || 720;
  const vh = video?.videoHeight || 720;
  const side = Math.min(vw, vh);
  const cap = document.createElement('canvas');
  cap.width = 1024;
  cap.height = 1024;
  const cctx = cap.getContext('2d');
  const shouldMirror = selfieMirrorOn && selfieFacingMode !== 'environment';
  if (shouldMirror) {
    cctx.translate(1024, 0);
    cctx.scale(-1, 1);
  }
  cctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, 1024, 1024);
  cap.toBlob((blob) => {
    cap.width = 0;
    cap.height = 0;
    stopSelfieCameraStream();
    document.getElementById('selfie-timer-modal').classList.add('hidden');
    if (!blob) return;
    const prefix = (purpose === 'hurt-cutout' || purpose === 'hurt-deck') ? 'hurt_face' : 'pose';
    const file = new File([blob], `${prefix}_${Date.now()}.png`, { type: 'image/png' });
    if (purpose === 'hurt-cutout') {
      openHurtChoiceModal(file, 'cutout');
    } else if (purpose === 'hurt-deck') {
      openHurtChoiceModal(file, 'deck');
    } else if (purpose === 'body-deck') {
      applyDeckBodyPhotoFile(file);
    } else if (typeof purpose === 'string' && purpose.startsWith('act-deck:')) {
      applyDeckActionPoseFile(purpose.split(':')[1], file);
    } else {
      processSelectedPhoto(file);
    }
  }, 'image/png');
}

async function startSelfieCameraStream() {
  stopSelfieCameraStream();
  const video = document.getElementById('selfie-live-video');
  try {
    const videoConstraint = selectedCameraDeviceId
      ? { deviceId: { exact: selectedCameraDeviceId }, width: { ideal: 1024 }, height: { ideal: 1024 } }
      : { facingMode: selfieFacingMode, width: { ideal: 1024 }, height: { ideal: 1024 } };

    selfieStream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraint,
      audio: false
    });
    video.srcObject = selfieStream;
    syncSelfieMirrorUI();
    await video.play();
    await refreshCameraDeviceDropdown();
    return true;
  } catch (_) {
    if (selectedCameraDeviceId) {
      selectedCameraDeviceId = '';
      return await startSelfieCameraStream();
    }
    showShareToast('カメラへのアクセスが非対応のため、標準カメラ選択を開きます');
    document.getElementById('selfie-timer-modal').classList.add('hidden');
    triggerNativeCameraFallback(selfieCapturePurpose);
    return false;
  }
}

function stopSelfieCameraStream() {
  if (selfieTimerId) {
    clearInterval(selfieTimerId);
    selfieTimerId = null;
  }
  if (selfieStream) {
    selfieStream.getTracks().forEach((t) => t.stop());
    selfieStream = null;
  }
  const video = document.getElementById('selfie-live-video');
  if (video) video.srcObject = null;
  document.getElementById('selfie-countdown-num')?.classList.add('hidden');
}

document.getElementById('btn-open-timer-cam')?.addEventListener('click', () => openLiveCameraModal('body'));
document.getElementById('btn-body-cam-cutout')?.addEventListener('click', () => {
  openLiveCameraModal('body');
});
document.getElementById('btn-hurt-cam-cutout')?.addEventListener('click', () => {
  openLiveCameraModal('hurt-cutout');
});
document.getElementById('btn-hurt-cam-deck')?.addEventListener('click', () => {
  closeDeckCustomizeModal();
  openLiveCameraModal('hurt-deck');
});

// 変顔撮影・選択後の2択モーダル（「自動で切り取る」vs「自分で編集する」）
let pendingHurtChoice = null; // { file, targetMode: 'cutout'|'deck', objectUrl }

async function openHurtChoiceModal(file, targetMode = 'cutout') {
  if (!file) return;
  const safety = await verifyUserPhotoSafety(file, {
    showCutoutBanner: targetMode === 'cutout'
  });
  if (!safety.ok) return;
  closeHurtChoiceModal();
  const objectUrl = URL.createObjectURL(file);
  pendingHurtChoice = { file, targetMode, objectUrl };
  const img = document.getElementById('hurt-choice-preview-img');
  if (img) img.src = objectUrl;
  document.getElementById('hurt-choice-modal')?.classList.remove('hidden');
}

function closeHurtChoiceModal() {
  if (pendingHurtChoice?.objectUrl) {
    try { URL.revokeObjectURL(pendingHurtChoice.objectUrl); } catch (_) {}
  }
  pendingHurtChoice = null;
  document.getElementById('hurt-choice-modal')?.classList.add('hidden');
}

document.getElementById('btn-close-hurt-choice')?.addEventListener('click', closeHurtChoiceModal);
document.getElementById('hurt-choice-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'hurt-choice-modal') closeHurtChoiceModal();
});
document.getElementById('btn-hurt-choice-auto')?.addEventListener('click', async () => {
  if (!pendingHurtChoice) return;
  const { file, targetMode } = pendingHurtChoice;
  closeHurtChoiceModal();
  if (targetMode === 'deck') {
    await applyDeckHurtFaceFile(file);
  } else {
    await applyCutoutHurtFaceFile(file);
  }
});
document.getElementById('btn-hurt-choice-manual')?.addEventListener('click', async () => {
  if (!pendingHurtChoice) return;
  const { file, targetMode } = pendingHurtChoice;
  closeHurtChoiceModal();
  closeDeckCustomizeModal();
  await openManualHurtPhotoInEditor(file, targetMode);
});

document.getElementById('btn-close-timer-cam').addEventListener('click', () => {
  stopSelfieCameraStream();
  document.getElementById('selfie-timer-modal').classList.add('hidden');
});

document.getElementById('selfie-camera-select').addEventListener('change', async (e) => {
  selectedCameraDeviceId = e.target.value || '';
  selfieFacingMode = 'user';
  // Virtual cameras (OBS / VTube Studio) are usually already oriented properly, so auto-hint if label contains OBS/VTube
  const labelTxt = (e.target.selectedOptions?.[0]?.textContent || '').toLowerCase();
  if (labelTxt.includes('obs') || labelTxt.includes('vtube') || labelTxt.includes('virtual')) {
    selfieMirrorOn = false;
  }
  await startSelfieCameraStream();
});

document.getElementById('btn-toggle-mirror-cam').addEventListener('click', () => {
  selfieMirrorOn = !selfieMirrorOn;
  syncSelfieMirrorUI();
});

document.getElementById('btn-flip-timer-cam').addEventListener('click', async () => {
  selectedCameraDeviceId = '';
  selfieFacingMode = selfieFacingMode === 'user' ? 'environment' : 'user';
  await startSelfieCameraStream();
});

document.getElementById('btn-instant-shutter')?.addEventListener('click', () => {
  if (selfieTimerId) return;
  captureCurrentSelfieFrame();
});

document.getElementById('btn-start-3sec-shutter').addEventListener('click', () => {
  if (selfieTimerId) return;
  const numEl = document.getElementById('selfie-countdown-num');
  let sec = 3;
  numEl.textContent = String(sec);
  numEl.classList.remove('hidden');
  playSE('cursor', 0.9);
  speakFastBrowserVoice('スリー', false);

  selfieTimerId = setInterval(() => {
    sec--;
    if (sec > 0) {
      numEl.textContent = String(sec);
      gsap.fromTo(numEl, { scale: 1.4 }, { scale: 1, duration: 0.25 });
      playSE('cursor', 0.9);
      speakFastBrowserVoice(sec === 2 ? 'ツー' : 'ワン', false);
    } else {
      clearInterval(selfieTimerId);
      selfieTimerId = null;
      numEl.classList.add('hidden');
      captureCurrentSelfieFrame();
    }
  }, 950);
});

document.getElementById('btn-settings-reset').addEventListener('click', () => {
  resetAppSettings();
  syncSettingsModalUI();
  showShareToast('初期値に戻しました！（「設定を保存して閉じる」で確定）');
});

// v16.0 3段階ドリルダウン「遊び方ガイド・ヘルプ」状態＆描画
let guideOpenCatId = null;
let guideActiveCatId = null;
let guideActiveTopicId = null;
let guideOpenSeq = 0;
let ctxHelpOpenSeq = 0;
let guideDeviceTab = (window.matchMedia?.('(pointer: coarse)')?.matches || window.innerWidth <= 820) ? 'touch' : 'mouse';

function escGuideHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderGuideTopicBodyHtml(topic, accent = '#0284c7', includeKicker = true) {
  let html = includeKicker
    ? `<div class="guide-v16-topic-kicker" style="--g-acc:${escGuideHtml(accent)}">■ ${escGuideHtml(topic.title)}</div>`
    : '';
  if (topic.headline) {
    html += `<h3 class="guide-v16-pop-headline">${escGuideHtml(topic.headline)}</h3>`;
  }
  if (topic.image) {
    html += `<div class="guide-v16-figure"><img src="${escGuideHtml(topic.image)}" alt="${escGuideHtml(topic.imageAlt || topic.title)}" loading="eager" /></div>`;
  }
  if (Array.isArray(topic.numbered) && topic.numbered.length > 0) {
    html += `<ol class="hud-guide-list guide-v16-numbered">${topic.numbered.map(([ttl, desc], idx) => (
      `<li><span class="hud-num-pill">${idx + 1}</span><div><strong>${escGuideHtml(ttl)}</strong><p>${escGuideHtml(desc)}</p></div></li>`
    )).join('')}</ol>`;
  }
  if (topic.controls) {
    const devTabs = [
      ['touch', 'スマホ'],
      ['mouse', 'マウス'],
      ['key', 'キーボード']
    ];
    const activeDev = topic.controls[guideDeviceTab] ? guideDeviceTab : 'touch';
    html += `<div class="guide-v16-ctrl-wrap">`;
    html += `<div class="guide-v16-dev-tabs" role="tablist">${devTabs.map(([k, lbl]) => (
      `<button type="button" class="guide-v16-dev-btn${activeDev === k ? ' active' : ''}" data-gdev="${k}">${lbl}</button>`
    )).join('')}</div>`;
    html += devTabs.map(([k]) => {
      const rows = topic.controls[k] || [];
      const diagramSvg = topic.ctrlGame ? `<div class="guide-v16-callout-box">${renderControlCalloutSvgSafe(topic.ctrlGame, k)}</div>` : '';
      const tableRows = rows.map(([keyLbl, actLbl]) => (
        `<div class="guide-v16-ctrl-pair"><span class="guide-v16-ctrl-key">${escGuideHtml(keyLbl)}</span><span class="guide-v16-ctrl-act">${escGuideHtml(actLbl)}</span></div>`
      )).join('');
      return `<div class="guide-v16-dev-pane${activeDev === k ? '' : ' hidden'}" data-gdev-pane="${k}">${diagramSvg}<div class="guide-v16-ctrl-table">${tableRows}</div></div>`;
    }).join('');
    html += `</div>`;
  }
  if (Array.isArray(topic.itemGroups) && topic.itemGroups.length > 0) {
    html += topic.itemGroups.map((grp) => `
      <div class="guide-v16-item-group">
        <div class="guide-v16-group-head" style="--g-acc:${escGuideHtml(grp.accent || accent)}">${escGuideHtml(grp.heading)}</div>
        <div class="guide-v16-item-grid">${(grp.items || []).map((it) => `
          <div class="guide-v16-item-card tone-${escGuideHtml(it.tone || 'slate')}">
            <div class="guide-v16-item-thumb"><img src="${escGuideHtml(it.img)}" alt="${escGuideHtml(it.title)}" loading="eager" /></div>
            <div class="guide-v16-item-copy"><strong>${escGuideHtml(it.title)}</strong><p>${escGuideHtml(it.text)}</p></div>
          </div>
        `).join('')}</div>
      </div>
    `).join('');
  }
  if (Array.isArray(topic.cards) && topic.cards.length > 0) {
    html += `<div class="guide-v16-cards">${topic.cards.map((c) => (
      `<div class="guide-v16-card tone-${escGuideHtml(c.tone || 'slate')}"><strong>${escGuideHtml(c.title)}</strong><p>${escGuideHtml(c.text)}</p></div>`
    )).join('')}</div>`;
  }
  return html;
}

let guideCategoriesCache = null;
let renderControlCalloutSvgCache = null;
let guideBundlePromise = null;

function getGuideCategories() {
  return guideCategoriesCache || [];
}

function renderControlCalloutSvgSafe(gameKey, devKey) {
  return typeof renderControlCalloutSvgCache === 'function'
    ? renderControlCalloutSvgCache(gameKey, devKey)
    : '';
}

async function ensureGuideBundleLoaded() {
  if (guideCategoriesCache && renderControlCalloutSvgCache) return true;
  if (!guideBundlePromise) {
    guideBundlePromise = Promise.all([
      import('./guide_data.js'),
      import('./guide_ctrl_diagrams.js')
    ]).then(([dataMod, diagMod]) => {
      guideCategoriesCache = dataMod.GUIDE_CATEGORIES || [];
      renderControlCalloutSvgCache = diagMod.renderControlCalloutSvg || (() => '');
      return true;
    }).catch((err) => {
      guideBundlePromise = null;
      console.warn('[GuideBundle]', err);
      return false;
    });
  }
  return guideBundlePromise;
}

function renderGuideV16() {
  const indexEl = document.getElementById('guide-v16-index');
  const detailEl = document.getElementById('guide-v16-detail');
  const backBtn = document.getElementById('btn-guide-back');
  const headingEl = document.getElementById('guide-modal-heading');
  const scrollEl = document.getElementById('guide-v16-scroll');
  if (!indexEl || !detailEl) return;
  const categories = getGuideCategories();

  if (guideActiveCatId && guideActiveTopicId) {
    const cat = categories.find((c) => c.id === guideActiveCatId);
    const topic = cat?.topics?.find((t) => t.id === guideActiveTopicId);
    if (cat && topic) {
      indexEl.classList.add('hidden');
      detailEl.classList.remove('hidden');
      backBtn?.classList.remove('hidden');
      if (headingEl) headingEl.textContent = (isEn() && GUIDE_EN_TITLES[cat.id]) ? GUIDE_EN_TITLES[cat.id] : cat.title;
      detailEl.innerHTML = renderGuideTopicBodyHtml(topic, cat.accent || '#0284c7', true);
      if (isEn()) {
        const kickerEl = detailEl.querySelector('.guide-v16-topic-kicker');
        if (kickerEl && GUIDE_EN_TITLES[topic.id]) {
          kickerEl.textContent = `■ ${GUIDE_EN_TITLES[topic.id]}`;
        }
        applyDomTranslations(detailEl);
      }
      if (scrollEl) scrollEl.scrollTop = 0;
      return;
    }
  }

  // 階層1・2：大カテゴリ一覧＋プルダウン小項目
  guideActiveCatId = null;
  guideActiveTopicId = null;
  detailEl.classList.add('hidden');
  indexEl.classList.remove('hidden');
  backBtn?.classList.add('hidden');
  if (headingEl) headingEl.textContent = t('遊び方ガイド・ヘルプ', 'How to Play & Help');

  indexEl.innerHTML = categories.map((cat) => {
    const isOpen = guideOpenCatId === cat.id;
    const topics = cat.topics || [];
    const catTitle = (isEn() && GUIDE_EN_TITLES[cat.id]) ? GUIDE_EN_TITLES[cat.id] : cat.title;
    const subHtml = isOpen
      ? `<div class="guide-v16-sublist">${topics.map((tp) => {
          const tpTitle = (isEn() && GUIDE_EN_TITLES[tp.id]) ? GUIDE_EN_TITLES[tp.id] : tp.title;
          return `<button type="button" class="guide-v16-subbtn" data-guide-cat="${escGuideHtml(cat.id)}" data-guide-topic="${escGuideHtml(tp.id)}"><span>${escGuideHtml(tpTitle)}</span><i>›</i></button>`;
        }).join('')}</div>`
      : '';
    return `<div class="guide-v16-cat-group${isOpen ? ' is-open' : ''}" style="--g-acc:${escGuideHtml(cat.accent || '#0ea5e9')}">
      <button type="button" class="guide-v16-catbtn${isOpen ? ' is-open' : ''}" data-guide-toggle="${escGuideHtml(cat.id)}" aria-expanded="${isOpen ? 'true' : 'false'}">
        <span class="guide-v16-caret">${isOpen ? '▼' : '▶'}</span>
        <span class="guide-v16-cat-title">${escGuideHtml(catTitle)}</span>
        <span class="guide-v16-cat-count">${isEn() ? `${topics.length} ${topics.length === 1 ? 'item' : 'items'}` : `${topics.length}項目`}</span>
      </button>${subHtml}
    </div>`;
  }).join('');
}

async function openGuideModal(initialCatId = null, initialTopicId = null) {
  ensureBGM();
  const reqId = ++guideOpenSeq;
  const modal = document.getElementById('guide-modal');
  guideOpenCatId = typeof initialCatId === 'string' ? initialCatId : null;
  guideActiveCatId = (typeof initialCatId === 'string' && typeof initialTopicId === 'string') ? initialCatId : null;
  guideActiveTopicId = (typeof initialCatId === 'string' && typeof initialTopicId === 'string') ? initialTopicId : null;
  await ensureGuideBundleLoaded();
  if (reqId !== guideOpenSeq) return;
  renderGuideV16();
  modal.classList.remove('hidden');
  resetModalScroll(modal);
  syncBattlePauseState();
}

function closeGuideModal() {
  guideOpenSeq++;
  const modal = document.getElementById('guide-modal');
  guideActiveCatId = null;
  guideActiveTopicId = null;
  guideOpenCatId = null;
  resetModalScroll(modal);
  modal.classList.add('hidden');
  syncBattlePauseState();
}

function openWhatIsGameModal() {
  ensureBGM();
  const modal = document.getElementById('what-is-game-modal');
  if (!modal) return;
  closeAllAccordions(modal);
  modal.classList.remove('hidden');
  resetModalScroll(modal);
}

function closeWhatIsGameModal() {
  const modal = document.getElementById('what-is-game-modal');
  if (!modal) return;
  closeAllAccordions(modal);
  resetModalScroll(modal);
  modal.classList.add('hidden');
}

document.getElementById('btn-title-whatis')?.addEventListener('click', openWhatIsGameModal);
document.getElementById('btn-close-whatis-modal')?.addEventListener('click', closeWhatIsGameModal);
document.getElementById('btn-whatis-open-guide')?.addEventListener('click', () => {
  closeWhatIsGameModal();
  openGuideModal();
});
document.getElementById('what-is-game-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'what-is-game-modal') closeWhatIsGameModal();
});

document.getElementById('btn-title-guide')?.addEventListener('click', () => openGuideModal());
document.getElementById('btn-lobby-guide')?.addEventListener('click', () => openGuideModal());
document.getElementById('btn-close-guide-modal').addEventListener('click', closeGuideModal);
document.getElementById('btn-guide-footer-close')?.addEventListener('click', closeGuideModal);
document.getElementById('btn-guide-back')?.addEventListener('click', () => {
  guideActiveTopicId = null;
  guideActiveCatId = null;
  renderGuideV16();
  playSE('cursor', 0.55);
});
document.getElementById('guide-modal').addEventListener('click', (e) => {
  if (e.target.id === 'guide-modal') {
    closeGuideModal();
    return;
  }
  const toggleBtn = e.target.closest?.('[data-guide-toggle]');
  if (toggleBtn) {
    const cid = toggleBtn.dataset.guideToggle;
    guideOpenCatId = (guideOpenCatId === cid) ? null : cid;
    renderGuideV16();
    playSE('cursor', 0.55);
    return;
  }
  const topicBtn = e.target.closest?.('[data-guide-topic]');
  if (topicBtn) {
    guideOpenCatId = topicBtn.dataset.guideCat;
    guideActiveCatId = topicBtn.dataset.guideCat;
    guideActiveTopicId = topicBtn.dataset.guideTopic;
    renderGuideV16();
    playSE('cursor', 0.65);
    return;
  }
  const devBtn = e.target.closest?.('[data-gdev]');
  if (devBtn) {
    const nextDev = devBtn.dataset.gdev || 'touch';
    guideDeviceTab = nextDev;
    const modal = document.getElementById('guide-modal');
    modal?.querySelectorAll('.guide-v16-dev-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.gdev === nextDev);
    });
    modal?.querySelectorAll('.guide-v16-dev-pane').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.gdevPane !== nextDev);
    });
    playSE('cursor', 0.55);
  }
});

let isTitleTransitionPlaying = false;
document.getElementById('btn-enter-lobby').addEventListener('click', () => {
  if (isTitleTransitionPlaying) return;
  isTitleTransitionPlaying = true;
  ensureBGM();
  updateLobbyCounts();
  const popTitleJa = GAME_INFO[activePopularLobbyGame]?.title || 'ぐらぐらバランスタワー';
  const popTitleEn = activePopularLobbyGame === 'ohajiki' ? 'Ohajiki Smash'
    : activePopularLobbyGame === 'ragdoll' ? 'Slapstick 1v1'
    : activePopularLobbyGame === 'wallhole' ? 'Panic Obstacle Run'
    : activePopularLobbyGame === 'findclone' ? 'Clone Hide & Seek'
    : 'Wobble Tower';
  setLobbyDogSpeech(t(
    `迷ったら人気No.1の「${popTitleJa}」から遊んでみてね！`,
    `Not sure where to start? Try #1 Popular "${popTitleEn}" first!`
  ));

  const overlay = document.getElementById('title-launch-transition');
  const startBtn = document.getElementById('btn-enter-lobby');
  const logoStage = document.getElementById('title-logo-stage');

  if (!overlay) {
    isTitleTransitionPlaying = false;
    showScreen('screen-lobby');
    return;
  }

  const ring = overlay.querySelector('.tlt-burst-ring');
  const badge = overlay.querySelector('.tlt-badge');
  const sunburst = overlay.querySelector('.tlt-sunburst');
  const stars = overlay.querySelectorAll('.tlt-st');

  overlay.classList.remove('hidden');
  gsap.killTweensOf([overlay, ring, badge, sunburst, stars, startBtn, logoStage]);

  const tl = gsap.timeline({
    onComplete: () => {
      overlay.classList.add('hidden');
      gsap.set([overlay, ring, badge, sunburst, stars, startBtn, logoStage], { clearProps: 'all' });
      isTitleTransitionPlaying = false;
    }
  });

  // 0.00s〜0.34s：スタートボタン弾み＆タイトルロゴポップ（ゆったり視認しやすいテンポ）
  tl.to(startBtn, { scale: 1.09, duration: 0.16, ease: 'power2.out' }, 0)
    .to(startBtn, { scale: 0.96, duration: 0.16, ease: 'power2.in' }, 0.16)
    .to(logoStage, { scale: 1.05, duration: 0.30, ease: 'back.out(2)' }, 0)
    // 0.22s〜1.28s：ポップなサンバースト＆「LET'S PLAY!!」カットイン幕を余裕をもって展開＆見せる
    .fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.34, ease: 'power2.out' }, 0.22)
    .fromTo(ring, { scale: 0.12, opacity: 1 }, { scale: 2.35, opacity: 0, duration: 0.92, ease: 'power2.out' }, 0.28)
    .fromTo(sunburst, { scale: 0.5, rotation: -35, opacity: 0 }, { scale: 1.15, rotation: 35, opacity: 1, duration: 1.10, ease: 'power2.out' }, 0.24)
    .fromTo(badge, { scale: 0.28, rotation: -8, opacity: 0 }, { scale: 1.04, rotation: 0, opacity: 1, duration: 0.48, ease: 'back.out(2.0)' }, 0.34)
    .fromTo(stars, { scale: 0, opacity: 0 }, { scale: 1.15, opacity: 1, duration: 0.46, stagger: 0.055, ease: 'back.out(2.2)' }, 0.40)
    // 1.32s：幕の裏でロビー画面へ切替
    .add(() => {
      showScreen('screen-lobby');
    }, 1.32)
    // 1.40s〜2.08s：幕がなめらかにフェードアウト＆拡大開放してロビー登場！（合計約2.08秒）
    .to(badge, { scale: 1.22, opacity: 0, duration: 0.44, ease: 'power2.in' }, 1.40)
    .to(stars, { scale: 1.55, opacity: 0, duration: 0.42, ease: 'power2.in' }, 1.40)
    .to(overlay, { opacity: 0, duration: 0.56, ease: 'power2.inOut' }, 1.50);
});

document.getElementById('btn-back-title').addEventListener('click', () => {
  document.getElementById('settings-modal')?.classList.add('hidden');
  clearReadyTimers();
  gpActive = false;
  gpStageIdx = 0;
  gpWins = 0;
  activeBattleStageMode = null;
  setBgmIntensity('normal');
  battleShaderFX.clear();
  try { window.screen?.orientation?.unlock?.(); } catch (_) {}
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
  showScreen('screen-title');
});

// =========================================================
// 各画面・モーダルの「？」ヘルプマーク → v16.1遊び方ガイドと同一ソース＆図解エンジンで即表示！
// =========================================================
const GAME_KEY_TO_GUIDE_CAT = {
  ohajiki: 'game01',
  bridge: 'game02',
  ragdoll: 'game03',
  wallhole: 'game04',
  findclone: 'game05',
  grandprix: 'grandprix'
};

function findGuideTopic(catId, topicId) {
  const cat = getGuideCategories().find((c) => c.id === catId);
  const topic = cat?.topics?.find((t) => t.id === topicId);
  return { cat, topic };
}

let activeCtxGuideCatId = null;

function buildContextHelpTopic(topicKey) {
  if (topicKey === 'prep_game') {
    return buildPrepGameHelpContent();
  }
  if (topicKey === 'params') {
    activeCtxGuideCatId = 'params';
    const { cat, topic } = findGuideTopic('params', 'params_overview');
    return {
      title: '能力値とタイプ',
      html: `<div class="guide-v16-detail">${renderGuideTopicBodyHtml(topic, cat?.accent || '#f59e0b', false)}</div>`
    };
  }
  if (topicKey === 'bridge_pick') {
    activeCtxGuideCatId = selectedGame === 'findclone' ? 'game05' : 'game02';
    return {
      title: '出場メンバー選出',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">最大5体ピック or ALLおまかせで出陣!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/ref_prep_rules.jpg" alt="準備画面メンバー選出" loading="eager" /></div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-amber"><strong>5体自由ピック</strong><p>好きなキャラを1〜5体選択！1体だけ選べば同じポーズ縛りプレイも楽しめます。</p></div>
          <div class="guide-v16-card tone-sky"><strong>ALLおまかせ（全キャラ）</strong><p>マイキャラデッキ登録済みの全キャラが出場対象になります。</p></div>
          <div class="guide-v16-card tone-orange"><strong>バランスタワーでの挙動</strong><p>選んだメンバーから完全ランダム（同じキャラ連続あり）で交互に降下します。</p></div>
          <div class="guide-v16-card tone-emerald"><strong>ニセモノかくれんぼでの挙動</strong><p>選んだメンバーから毎ラウンド重複なしシャッフルでお題が出題されます。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'deck_pack') {
    activeCtxGuideCatId = 'customize';
    return {
      title: 'キャラパック保存・読み込み',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">登録キャラ一式をワンタップで引越し＆共有!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/ref_deck_poses.jpg" alt="マイキャラデッキとキャラパックボタン" loading="eager" /></div>
        <div class="ctx-flow-diagram">
          <span class="ctx-flow-step">① キャラパック保存<small>.json書き出し</small></span>
          <span class="ctx-flow-arrow">→</span>
          <span class="ctx-flow-step">② ファイル送信<small>LINE / Discord等</small></span>
          <span class="ctx-flow-arrow">→</span>
          <span class="ctx-flow-step">③ パック読込<small>デッキへ一括追加!</small></span>
        </div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-emerald"><strong>完全ローカル保存で安心</strong><p>キャラデータはすべてブラウザ内のみに保存され、外部サーバーへ勝手に送信されません。</p></div>
          <div class="guide-v16-card tone-sky"><strong>最大16体まとめて共有</strong><p>変顔・6技ポーズ・一言吹き出しも含めて丸ごとパック化できます。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'deck_detail') {
    activeCtxGuideCatId = 'customize';
    const { cat, topic } = findGuideTopic('customize', 'cust_hurt_poses');
    return {
      title: 'キャラ詳細・変顔＆6技ポーズ',
      html: `<div class="guide-v16-detail">
        ${renderGuideTopicBodyHtml(topic, cat?.accent || '#3b82f6', false)}
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-amber"><strong>未登録の技は自動変形</strong><p>6技ポーズを登録しなくても、1枚の全身写真から骨格自動変形でしっかり動きます。</p></div>
          <div class="guide-v16-card tone-sky"><strong>一言吹き出し（最大12文字）</strong><p>「攻撃・成功」「被弾・ミス」「KO・負け」の3枠を全ゲーム共通で設定できます。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'player_profile') {
    activeCtxGuideCatId = 'customize';
    return {
      title: 'プレイヤー名＆丸型プロフィール画像',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">名前＆丸型アイコンが全バトルへ自動反映!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/ref_profile_stamps.jpg" alt="プレイヤー設定画面" loading="eager" /></div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-sky"><strong>反映される場所</strong><p>名前（最大6文字）と丸型画像は、試合中HUD・試合開始VS画面・先攻コイントス・勝敗カードに表示されます。</p></div>
          <div class="guide-v16-card tone-amber"><strong>ドラッグ＆拡大で丸く切り抜き</strong><p>写真を選ぶとドラッグ移動＆スライダー拡大で顔位置を自由に調整可能。未登録時は使用キャラを表示します。</p></div>
          <div class="guide-v16-card tone-emerald"><strong>安心のローカル保存</strong><p>画像はブラウザ内のみに保存され、外部サーバーへ一切送信されません。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'stamps') {
    activeCtxGuideCatId = 'customize';
    return {
      title: '対戦スタンプ編集',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">全4枠のアイコン＆セリフを自由カスタム!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/ref_profile_stamps.jpg" alt="対戦スタンプ編集画面" loading="eager" /></div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-orange"><strong>16種アイコン×最大8文字</strong><p>お気に入りのアイコンとセリフを組み合わせて保存すると、すべてのゲームで即使えます。</p></div>
          <div class="guide-v16-card tone-sky"><strong>バトル中の見え方</strong><p>試合中はすっきりアイコンのみ表示され、押した瞬間に吹き出しでセリフが飛び出します！</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'cutout') {
    activeCtxGuideCatId = 'customize';
    const { cat, topic } = findGuideTopic('customize', 'cust_cutout');
    return {
      title: 'キャラ作成・AI切り抜きガイド',
      html: `<div class="guide-v16-detail">
        ${renderGuideTopicBodyHtml(topic, cat?.accent || '#3b82f6', false)}
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-emerald"><strong>◎ OKな写真</strong><p>自分・許可済みの友達・自分のVTuber立ち絵／3Dアバターの全身写真！</p></div>
          <div class="guide-v16-card tone-pink"><strong>✕ NGな写真</strong><p>芸能人・アニメ画像・無断撮影・名札や過度な露出のある写真は禁止です。</p></div>
          <div class="guide-v16-card tone-amber"><strong>作成済キャラの再編集＆お題ガチャ</strong><p>登録済みキャラの修正はマイキャラデッキ一覧の「キャラをカスタマイズ」からいつでもOK。ポーズに迷ったらお題ガチャを回そう！</p></div>
          <div class="guide-v16-card tone-purple"><strong>変顔（顔だけ登録・任意）</strong><p>写真を選ぶとAIが顔部分だけを自動切り抜きし、被弾やKO時だけ元のポーズのまま顔が変顔に変わります。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'photo_editor') {
    activeCtxGuideCatId = 'safety';
    return {
      title: '詳細編集スタジオ 操作ガイド',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">最大400%拡大で切り抜き＆478点AI顔隠し!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/diag_face_ai_flow.jpg" alt="切り抜き・478点AI顔隠しフロー" loading="eager" /></div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-sky"><strong>拡大・縮小＆移動</strong><p>PC：マウスホイール拡大／右ドラッグ・Space移動。スマホ：2本指ピンチ拡大移動。「移動」ボタンONでも左ドラッグOK！</p></div>
          <div class="guide-v16-card tone-emerald"><strong>4種自動切り抜き＋手動ブラシ</strong><p>実写AI・二次元高精細AI・透過PNGそのまま・GB透過を切替可能。消しゴム・復元・モザイク筆（丸/四角/棒）で微調整！</p></div>
          <div class="guide-v16-card tone-amber"><strong>顔隠し（ピクセル焼き込み保護）</strong><p>黄色枠ドラッグで位置微調整可。保存時に画像ピクセルへ直接焼き込むため素顔データは一切残りません。</p></div>
          <div class="guide-v16-card tone-purple"><strong>サイズ・回転・反転</strong><p>キャラ倍率（80〜125%）・傾き（±45°）・左右反転・中央フィットでポーズをベスト角度に仕上げられます。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'online') {
    activeCtxGuideCatId = 'safety';
    const { cat, topic } = findGuideTopic('safety', 'safe_privacy');
    return {
      title: 'オンライン対戦・安全機能',
      html: `<div class="guide-v16-detail">
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-purple"><strong>4桁ルーム＆ワンタップ0秒合流</strong><p>ホスト（1P）がルームを作って招待リンク・QRコード・4桁番号を共有するだけで、ログイン不要で離れた友達と全5種目のオンライン対戦ができます。</p></div>
          <div class="guide-v16-card tone-sky"><strong>ホスト（1P）専権＆ゲスト（2P）準備OK</strong><p>種目・ルール選択とバトル開始は部屋を作ったホスト（1P）のみが行えます。ゲスト（2P）はホストの設定をリアルタイムで見ながらキャラを選び、「準備OK！」ボタンを押して待機します。</p></div>
          <div class="guide-v16-card tone-slate"><strong>初回シルエット保護（設定でON/OFF）</strong><p>合流直後は相手キャラを安全な「？シルエット」で表示します（設定画面からON/OFF切替可）。確認後にワンタップで実写表示へ切り替えられます。</p></div>
        </div>
        ${renderGuideTopicBodyHtml(topic, cat?.accent || '#10b981', false)}
      </div>`
    };
  }
  if (topicKey === 'settings') {
    activeCtxGuideCatId = 'settings';
    const { cat, topic } = findGuideTopic('settings', 'set_audio_battle');
    const acc = findGuideTopic('settings', 'set_accessibility').topic;
    return {
      title: 'ゲーム設定・アクセシビリティ',
      html: `<div class="guide-v16-detail">
        ${renderGuideTopicBodyHtml(topic, cat?.accent || '#64748b', false)}
        <div class="guide-v16-cards">${(acc?.cards || []).map((c) => (
          `<div class="guide-v16-card tone-${escGuideHtml(c.tone || 'slate')}"><strong>${escGuideHtml(c.title)}</strong><p>${escGuideHtml(c.text)}</p></div>`
        )).join('')}</div>
      </div>`
    };
  }
  if (topicKey === 'ragdoll_layout') {
    activeCtxGuideCatId = 'game03';
    return {
      title: 'タイマンバトル ボタン配置カスタム',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">4つの透過丸ボタンを親指ベスト位置へ!!</h3>
        <div class="guide-v16-figure"><img src="/assets/guide/ref_ragdoll_layout.jpg" alt="ボタン配置カスタム画面" loading="eager" /></div>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-pink"><strong>自由ドラッグ＆3種プリセット</strong><p>プレビュー上の守・弱・強・SPをドラッグ移動！標準／右利き集中／左利き反転のワンタップ切替も用意しています。</p></div>
          <div class="guide-v16-card tone-sky"><strong>大きさ＆透過濃さ調整</strong><p>スライダーでボタンサイズ（70〜135%）と透過度（35〜95%）を自動保存カスタマイズできます。</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'selfie_cam') {
    activeCtxGuideCatId = 'customize';
    return {
      title: '3秒タイマー全身撮影ガイド',
      html: `<div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">型枠なしフリー撮影＆VTuber仮想カメラ対応!!</h3>
        <div class="guide-v16-cards">
          <div class="guide-v16-card tone-amber"><strong>3秒カウントで離れて全身ポーズ</strong><p>スマホを立てかけてシャッターを押すと3秒後に撮影！型枠がないのでどんな大の字・ジャンプも自由に撮れます。</p></div>
          <div class="guide-v16-card tone-sky"><strong>OBS仮想カメラ / VTube Studio対応</strong><p>カメラ機器プルダウンから仮想カメラを選べば、VTuber・3Dアバターもそのまま撮影して参戦できます！</p></div>
        </div>
      </div>`
    };
  }
  if (topicKey === 'result_collage' || topicKey === 'scoop_album' || topicKey === 'titles_collection') {
    activeCtxGuideCatId = 'customize';
    const { cat, topic } = findGuideTopic('customize', 'cust_titles_album');
    const titleMap = {
      result_collage: '決着スクープ画像・記念館ガイド',
      scoop_album: '決着スクープ記念館（マイアルバム）',
      titles_collection: '称号コレクション（全40種）'
    };
    return {
      title: titleMap[topicKey] || '称号コレクション＆決着スクープ記念館',
      html: `<div class="guide-v16-detail">${renderGuideTopicBodyHtml(topic, cat?.accent || '#3b82f6', false)}</div>`
    };
  }
  if (topicKey === 'gp_rank_cert') {
    activeCtxGuideCatId = 'grandprix';
    const { cat, topic } = findGuideTopic('grandprix', 'gp_dan_rank');
    return {
      title: 'H-1段位認定＆認定証（1人プレイ専用）',
      html: `<div class="guide-v16-detail">${renderGuideTopicBodyHtml(topic, cat?.accent || '#eab308', false)}</div>`
    };
  }
  activeCtxGuideCatId = null;
  return buildContextHelpTopic('params');
}

function buildPrepGameHelpContent() {
  const inBattle = document.body.classList.contains('in-battle-mode');
  const effectiveGame = (inBattle && activeBattleStageMode) ? activeBattleStageMode : selectedGame;
  const info = GAME_INFO[effectiveGame] || GAME_INFO.ohajiki;
  const catId = GAME_KEY_TO_GUIDE_CAT[effectiveGame] || 'game01';
  activeCtxGuideCatId = catId;
  const cat = getGuideCategories().find((c) => c.id === catId);
  const topics = cat?.topics || [];

  // タブ並び：操作方法を先頭にして最速アクセス！（バトル中も準備画面も1タップで図解へ）
  const orderedTopics = [
    ...topics.filter((t) => t.controls),
    ...topics.filter((t) => !t.controls)
  ];

  const allRuleOptions = [...(info.ruleOptions || []), COMMON_CPU_DIFF_RULE_OPTION];
  const ruleOptionsHtml = allRuleOptions
    .map((grp) => `
      <div class="ctx-rule-opt-group">
        <div class="ctx-rule-opt-group-title">${grp.group}</div>
        <ul class="ctx-rule-opt-list">
          ${grp.items.map(([label, desc]) => `<li><span class="ctx-rule-opt-pill">${label}</span><span class="ctx-rule-opt-desc">${desc}</span></li>`).join('')}
        </ul>
      </div>
    `)
    .join('');

  const tabItems = orderedTopics.map((t) => ({
    key: t.id,
    label: t.title
      .replace('バトル画面の見方', '画面の見方')
      .replace('BANK HIT! ＆ 壁破壊・落下予測', 'BANK・予測')
      .replace('アイテム＆罠ギミック', 'アイテム＆罠')
      .replace('ステージ・ルール＆サドンデス', 'ステージ・ルール')
      .replace('台座・ルール＆ランダム選出', '台座・ルール')
      .replace('3すくみ・技＆受身TECH!', '3すくみ・技')
      .replace('6技ポーズ・ボタン配置・設定', '配置・アリーナ')
      .replace('障害物一覧＆コース・ライフ', '障害物一覧')
      .replace('ニセモノ図鑑＆メンバー選出', 'ニセモノ図鑑')
      .replace('段位認定＆認定証（1人用）', '段位認定(1人用)'),
    html: `<div class="guide-v16-detail">${renderGuideTopicBodyHtml(t, cat?.accent || '#0ea5e9', false)}</div>`
  }));

  tabItems.push({
    key: '__rule_options__',
    label: '設定オプション',
    html: `
      <div class="guide-v16-detail">
        <h3 class="guide-v16-pop-headline">ルール・設定オプション説明</h3>
        <div class="ctx-rule-opts-grid">${ruleOptionsHtml}</div>
      </div>
    `
  });

  const tabsNav = `<div class="ctx-v16-tabs" role="tablist">${tabItems.map((it, idx) => (
    `<button type="button" class="ctx-v16-tab${idx === 0 ? ' active' : ''}" data-ctx-tab="${escGuideHtml(it.key)}">${escGuideHtml(it.label)}</button>`
  )).join('')}</div>`;
  const tabPanes = tabItems.map((it, idx) => (
    `<div class="ctx-v16-pane${idx === 0 ? '' : ' hidden'}" data-ctx-pane="${escGuideHtml(it.key)}">${it.html}</div>`
  )).join('');

  return {
    title: `${info.num} ${info.title}`,
    html: `${tabsNav}${tabPanes}`
  };
}

async function openContextHelp(topicKey) {
  const modal = document.getElementById('context-help-modal');
  const titleEl = document.getElementById('ctx-help-title');
  const bodyEl = document.getElementById('ctx-help-body');
  if (!modal || !titleEl || !bodyEl) return;
  const reqId = ++ctxHelpOpenSeq;
  await ensureGuideBundleLoaded();
  if (reqId !== ctxHelpOpenSeq) return;
  const data = buildContextHelpTopic(topicKey);
  titleEl.textContent = data.title;
  bodyEl.innerHTML = data.html;
  if (isEn()) {
    applyDomTranslations(modal);
  }
  closeAllAccordions(modal);
  playSE('pop', 0.72);
  modal.classList.remove('hidden');
  resetModalScroll(modal);
  syncBattlePauseState();
}

function closeContextHelp() {
  ctxHelpOpenSeq++;
  const modal = document.getElementById('context-help-modal');
  if (!modal) return;
  closeAllAccordions(modal);
  resetModalScroll(modal);
  modal.classList.add('hidden');
  syncBattlePauseState();
}

document.querySelectorAll('.ctx-help-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openContextHelp(btn.dataset.helpTopic);
  });
});
document.getElementById('btn-close-ctx-help')?.addEventListener('click', closeContextHelp);
document.getElementById('context-help-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'context-help-modal') {
    closeContextHelp();
    return;
  }
  const tabBtn = e.target.closest?.('[data-ctx-tab]');
  if (tabBtn) {
    const key = tabBtn.dataset.ctxTab;
    const body = document.getElementById('ctx-help-body');
    body?.querySelectorAll('.ctx-v16-tab').forEach((b) => b.classList.toggle('active', b.dataset.ctxTab === key));
    body?.querySelectorAll('.ctx-v16-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.ctxPane !== key));
    if (body) body.scrollTop = 0;
    playSE('cursor', 0.55);
    return;
  }
  const devBtn = e.target.closest?.('[data-gdev]');
  if (devBtn) {
    const nextDev = devBtn.dataset.gdev || 'touch';
    guideDeviceTab = nextDev;
    const body = document.getElementById('ctx-help-body');
    body?.querySelectorAll('.guide-v16-dev-btn').forEach((b) => b.classList.toggle('active', b.dataset.gdev === nextDev));
    body?.querySelectorAll('.guide-v16-dev-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.gdevPane !== nextDev));
    playSE('cursor', 0.55);
  }
});
document.getElementById('btn-ctx-help-open-guide')?.addEventListener('click', () => {
  const targetCat = activeCtxGuideCatId;
  closeContextHelp();
  openGuideModal(targetCat);
});

function setPlayMode(mode) {
  playMode = mode;
  document.getElementById('tab-single').classList.toggle('active', mode === 'single');
  document.getElementById('tab-multi').classList.toggle('active', mode === 'multi');
  document.getElementById('multi-subbar').classList.toggle('hidden', mode !== 'multi');
}

// ロビー「🔰 迷ったらコレ！（人気No.1）」バッジ対象種目
// ・初期値：一番気軽に遊べる『ぐらぐらバランスタワー（bridge）』
// ・Cloudflare Workers + SQLite DO（1時間エッジキャッシュ）の全プレイヤー実プレイ数集計と自動連動（50試合到達後に1位種目へ自動追従）
const DEFAULT_POPULAR_LOBBY_GAME = 'bridge';
const POPULAR_VALID_GAMES = ['bridge', 'ohajiki', 'ragdoll', 'wallhole', 'findclone'];
const POPULAR_SESSION_CACHE_KEY = 'htb_popular_top_game_v1';
const POPULAR_SESSION_TTL_MS = 30 * 60 * 1000;
let activePopularLobbyGame = DEFAULT_POPULAR_LOBBY_GAME;
let lastPopularReportAt = 0;

function applyPopularLobbyGameBadge(gameKey = activePopularLobbyGame) {
  const targetKey = POPULAR_VALID_GAMES.includes(gameKey) ? gameKey : DEFAULT_POPULAR_LOBBY_GAME;
  activePopularLobbyGame = targetKey;
  let badge = document.getElementById('lobby-popular-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.id = 'lobby-popular-badge';
    badge.className = 'lobby-popular-badge';
  }
  badge.textContent = t('🔰 迷ったらコレ！（人気No.1）', '🔰 Start Here! (#1 Popular)');
  document.querySelectorAll('.lobby-game-card').forEach((card) => {
    const isTarget = card.dataset.game === targetKey;
    card.classList.toggle('is-popular-pick', isTarget);
    if (isTarget && badge.parentElement !== card) {
      card.insertBefore(badge, card.firstChild);
    }
  });
}

async function fetchPopularLobbyGameFromRelay() {
  try {
    const rawCached = sessionStorage.getItem(POPULAR_SESSION_CACHE_KEY);
    if (rawCached) {
      const parsed = JSON.parse(rawCached);
      if (parsed && POPULAR_VALID_GAMES.includes(parsed.topGame) && (Date.now() - Number(parsed.ts || 0) < POPULAR_SESSION_TTL_MS)) {
        applyPopularLobbyGameBadge(parsed.topGame);
        return parsed.topGame;
      }
    }
  } catch (_) {}

  // ローカル開発・自動テスト環境では不要な外部通信を行わず初期値（bridge）を維持
  if (isCustomRelayOverrideAllowed()) return activePopularLobbyGame;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
  try {
    const res = await fetch(`${DEFAULT_RELAY_HTTP_URL}/stats/popular`, {
      method: 'GET',
      mode: 'cors',
      signal: ctrl?.signal
    });
    if (!res.ok) return activePopularLobbyGame;
    const data = await res.json();
    if (data && POPULAR_VALID_GAMES.includes(data.topGame)) {
      applyPopularLobbyGameBadge(data.topGame);
      try {
        sessionStorage.setItem(POPULAR_SESSION_CACHE_KEY, JSON.stringify({ topGame: data.topGame, ts: Date.now() }));
      } catch (_) {}
      return data.topGame;
    }
  } catch (_) {
    // オフライン・通信エラー時は初期値『ぐらぐらバランスタワー』を安全維持
  } finally {
    if (timer) clearTimeout(timer);
  }
  return activePopularLobbyGame;
}

function reportGamePlayForPopularity(stageMode) {
  if (!POPULAR_VALID_GAMES.includes(stageMode)) return;
  if (isCustomRelayOverrideAllowed()) return;
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  const now = Date.now();
  if (now - lastPopularReportAt < 10000) return;
  lastPopularReportAt = now;
  try {
    fetch(`${DEFAULT_RELAY_HTTP_URL}/stats/play`, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: stageMode }),
      keepalive: true
    }).catch(() => {});
  } catch (_) {}
}

document.getElementById('tab-single').addEventListener('click', () => setPlayMode('single'));
document.getElementById('tab-multi').addEventListener('click', () => {
  requireTermsConsent(() => setPlayMode('multi'));
});

function syncLobbyRecordBadges() {
  applyPopularLobbyGameBadge(activePopularLobbyGame);
  const rec = loadRecords();
  document.querySelectorAll('[data-rec-game]').forEach((el) => {
    const label = getLobbyRecordLabel(el.dataset.recGame, rec);
    if (label) {
      el.textContent = translateDynamicText(label);
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  });
}

function updateLobbyCounts() {
  const cntEl = document.getElementById('lobby-deck-count');
  if (cntEl) cntEl.textContent = String(deck.length);
  syncLobbyRecordBadges();
  syncTitlesSummaryBadges();
}

const LOBBY_DOG_HINTS = {
  ohajiki: 'おはじきスマッシュ！ラウンド先取戦で大激突！',
  bridge: 'ぐらぐらバランスタワー！ポーズキャラを交互に回転投下して積み上げろ！',
  ragdoll: 'ぼこすかタイマンバトル！弱・強・持続ガードとタイプ別必殺技でK.O.せよ！',
  wallhole: 'ドキドキしょうがいパニック！迫るカベ穴・ハードル・サメをかわし続けろ！',
  findclone: 'ぞろぞろニセモノかくれんぼ！大群衆から本物1体だけを早押し捕獲！',
  grandprix: 'H-1グランプリ（3種/5種ツアー）！連戦して総合チャンピオンを決めろ！'
};

document.querySelectorAll('.lobby-game-card').forEach((card) => {
  card.addEventListener('pointerenter', () => {
    const hint = LOBBY_DOG_HINTS[card.dataset.game];
    if (hint) setLobbyDogSpeech(hint);
  });
  card.addEventListener('click', () => {
    if (playMode === 'multi' && !p2p.isOnline()) {
      selectedGame = card.dataset.game;
      returnScreenFromOnline = 'screen-lobby';
      syncOnlineShareLabels();
      updateToyboxWaitingRoomUI();
      syncSafeModeUI();
      showScreen('screen-online');
      showShareToast(t(
        'オンライン対戦はまずルームを作るか、4桁番号で合流しよう！',
        'Create a room or enter a 4-digit code to battle online!'
      ));
      return;
    }
    if (isOnlineGuest()) {
      playSE('pop', 0.72);
      showScreen('screen-game-prep');
      renderGamePrepScreen();
      showShareToast(t(
        'ホスト（1P）が種目・ルールを選びます！準備画面でキャラを選んで待とう',
        'Host (1P) selects the game & rules! Pick your fighter on the prep screen.'
      ));
      return;
    }
    const prevGame = selectedGame;
    selectedGame = card.dataset.game;
    editingSlot = 'p1';
    if (isOnlineHost() && prevGame !== selectedGame) {
      onlineGuestReady = false;
    }
    showScreen('screen-game-prep');
    renderGamePrepScreen();
    if (isOnlineHost()) {
      broadcastHostLobbyState('prep');
    }
  });
});

document.getElementById('btn-lobby-cutout').addEventListener('click', () => {
  returnScreenFromCutout = 'screen-lobby';
  openCutoutEditor();
});

function syncProfileAvatarUI() {
  const customUrl = loadProfileAvatarDataUrl();
  const hasCustom = Boolean(customUrl);
  const fallbackSrc = getP1Fighter()
    ? getFighterPreviewSrcRespectingSafeMode(getP1Fighter(), false)
    : '';
  const dispSrc = hasCustom ? customUrl : fallbackSrc;

  ['player-avatar-preview-img', 'prep-p1-avatar-img'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (dispSrc) el.src = dispSrc;
    el.classList.toggle('is-custom-profile', hasCustom);
  });

  const statusEl = document.getElementById('player-avatar-status-text');
  if (statusEl) {
    statusEl.textContent = hasCustom
      ? '登録済み（コイントス・試合HUD・勝敗カードに表示中）'
      : '未登録（各試合の使用キャラ画像を自動表示）';
  }
  const clearBtn = document.getElementById('btn-clear-player-avatar');
  if (clearBtn) clearBtn.disabled = !hasCustom;
}

// =========================================================
// プレイヤー設定画面 (#screen-player-profile) ＋ 丸型自由トリミングエディタ
// =========================================================
const playerCropState = {
  img: null,
  zoom: 1.2,
  offsetX: 0,
  offsetY: 0,
  dragging: false,
  dragStartX: 0,
  dragStartY: 0,
  baseOffsetX: 0,
  baseOffsetY: 0
};

function renderPlayerCropCanvas() {
  const cv = document.getElementById('player-crop-canvas');
  if (!cv || !playerCropState.img) return;
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const img = playerCropState.img;
  const sw = img.naturalWidth || img.width || 256;
  const sh = img.naturalHeight || img.height || 256;
  const baseScale = Math.max(W / sw, H / sh);
  const scale = baseScale * playerCropState.zoom;
  const dw = sw * scale;
  const dh = sh * scale;

  // 画像が円の端から隙間を作らないようドラッグ範囲を自動クランプ
  const maxOx = Math.max(0, (dw - W * 0.88) * 0.5);
  const maxOy = Math.max(0, (dh - H * 0.88) * 0.5);
  playerCropState.offsetX = Math.max(-maxOx, Math.min(maxOx, playerCropState.offsetX));
  playerCropState.offsetY = Math.max(-maxOy, Math.min(maxOy, playerCropState.offsetY));

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#140c2c';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(
    img,
    (W - dw) * 0.5 + playerCropState.offsetX,
    (H - dh) * 0.5 + playerCropState.offsetY,
    dw,
    dh
  );

  // 円外を半透明マスクで暗くして切り抜き範囲を明確に可視化！
  const r = W * 0.44;
  ctx.save();
  ctx.fillStyle = 'rgba(14, 8, 34, 0.62)';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.arc(W * 0.5, H * 0.5, r, 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  ctx.strokeStyle = '#ffe047';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(W * 0.5, H * 0.5, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(W * 0.5 - r, H * 0.5); ctx.lineTo(W * 0.5 + r, H * 0.5);
  ctx.moveTo(W * 0.5, H * 0.5 - r); ctx.lineTo(W * 0.5, H * 0.5 + r);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function exportCroppedPlayerAvatarDataUrl() {
  const cv = document.getElementById('player-crop-canvas');
  const img = playerCropState.img;
  if (!cv || !img) return null;
  const W = cv.width;
  const H = cv.height;
  const r = W * 0.44;
  const sw = img.naturalWidth || img.width || 256;
  const sh = img.naturalHeight || img.height || 256;
  const baseScale = Math.max(W / sw, H / sh);
  const scale = baseScale * playerCropState.zoom;
  const dw = sw * scale;
  const dh = sh * scale;

  const outSize = 256;
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, outSize, outSize);

  // 円内接矩形 (cx-r .. cx+r) を 256x256 へぴったり写像
  const factor = outSize / (r * 2);
  const imgLeft = (W - dw) * 0.5 + playerCropState.offsetX;
  const imgTop = (H - dh) * 0.5 + playerCropState.offsetY;
  const cropLeft = W * 0.5 - r;
  const cropTop = H * 0.5 - r;
  octx.drawImage(
    img,
    (imgLeft - cropLeft) * factor,
    (imgTop - cropTop) * factor,
    dw * factor,
    dh * factor
  );
  const dataUrl = out.toDataURL('image/jpeg', 0.90);
  out.width = 0; out.height = 0;
  return dataUrl;
}

function openPlayerProfileScreen() {
  document.getElementById('player-crop-stage-wrap')?.classList.add('hidden');
  playerCropState.img = null;
  syncUsernameInputsUI();
  syncProfileAvatarUI();
  showScreen('screen-player-profile');
}

function closeCustomizeModal() {
  document.getElementById('customize-modal')?.classList.add('hidden');
}

document.getElementById('btn-lobby-customize').addEventListener('click', () => {
  updateLobbyCounts();
  const modal = document.getElementById('customize-modal');
  modal.classList.remove('hidden');
  resetModalScroll(modal);
});
document.getElementById('btn-custom-open-player')?.addEventListener('click', () => {
  closeCustomizeModal();
  openPlayerProfileScreen();
});
document.getElementById('btn-player-profile-back')?.addEventListener('click', () => {
  updateLobbyCounts();
  showScreen('screen-lobby');
});
document.getElementById('btn-player-profile-settings')?.addEventListener('click', () => {
  openSettingsModal();
});
document.getElementById('player-avatar-file-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const safety = await verifyUserPhotoSafety(file);
  if (!safety.ok) return;
  try {
    const rawUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = rawUrl;
    });
    playerCropState.img = img;
    playerCropState.zoom = 1.2;
    playerCropState.offsetX = 0;
    playerCropState.offsetY = 0;
    const zSl = document.getElementById('player-crop-zoom');
    const zVl = document.getElementById('player-crop-zoom-val');
    if (zSl) zSl.value = '120';
    if (zVl) zVl.textContent = '120%';
    document.getElementById('player-crop-stage-wrap')?.classList.remove('hidden');
    renderPlayerCropCanvas();
  } catch (err) {
    console.warn('[PlayerAvatarCropLoad]', err);
    showShareToast('画像の読み込みに失敗しました。別の写真をお試しください。');
  }
});
(() => {
  const cropCv = document.getElementById('player-crop-canvas');
  if (!cropCv) return;
  cropCv.addEventListener('pointerdown', (e) => {
    if (!playerCropState.img) return;
    cropCv.setPointerCapture?.(e.pointerId);
    playerCropState.dragging = true;
    playerCropState.dragStartX = e.clientX;
    playerCropState.dragStartY = e.clientY;
    playerCropState.baseOffsetX = playerCropState.offsetX;
    playerCropState.baseOffsetY = playerCropState.offsetY;
  });
  cropCv.addEventListener('pointermove', (e) => {
    if (!playerCropState.dragging || !playerCropState.img) return;
    const rect = cropCv.getBoundingClientRect();
    const scaleX = cropCv.width / Math.max(1, rect.width);
    const scaleY = cropCv.height / Math.max(1, rect.height);
    playerCropState.offsetX = playerCropState.baseOffsetX + (e.clientX - playerCropState.dragStartX) * scaleX;
    playerCropState.offsetY = playerCropState.baseOffsetY + (e.clientY - playerCropState.dragStartY) * scaleY;
    renderPlayerCropCanvas();
  });
  const endDrag = () => { playerCropState.dragging = false; };
  cropCv.addEventListener('pointerup', endDrag);
  cropCv.addEventListener('pointercancel', endDrag);
  cropCv.addEventListener('wheel', (e) => {
    if (!playerCropState.img) return;
    e.preventDefault();
    const nextPct = Math.max(100, Math.min(350, Math.round(playerCropState.zoom * 100 - Math.sign(e.deltaY) * 14)));
    playerCropState.zoom = nextPct / 100;
    const zSl = document.getElementById('player-crop-zoom');
    const zVl = document.getElementById('player-crop-zoom-val');
    if (zSl) zSl.value = String(nextPct);
    if (zVl) zVl.textContent = `${nextPct}%`;
    renderPlayerCropCanvas();
  }, { passive: false });
})();
document.getElementById('player-crop-zoom')?.addEventListener('input', (e) => {
  const pct = Math.max(100, Math.min(350, Number(e.target.value) || 120));
  playerCropState.zoom = pct / 100;
  const zVl = document.getElementById('player-crop-zoom-val');
  if (zVl) zVl.textContent = `${pct}%`;
  renderPlayerCropCanvas();
});
document.getElementById('btn-player-crop-cancel')?.addEventListener('click', () => {
  playerCropState.img = null;
  document.getElementById('player-crop-stage-wrap')?.classList.add('hidden');
});
document.getElementById('btn-player-crop-save')?.addEventListener('click', async () => {
  const dataUrl = exportCroppedPlayerAvatarDataUrl();
  if (!dataUrl) return;
  await saveProfileAvatarDataUrl(dataUrl);
  playerCropState.img = null;
  document.getElementById('player-crop-stage-wrap')?.classList.add('hidden');
  syncProfileAvatarUI();
  showShareToast('プレイヤー画像を保存しました！');
});
document.getElementById('btn-clear-player-avatar')?.addEventListener('click', () => {
  clearProfileAvatar();
  syncProfileAvatarUI();
  showShareToast('プレイヤー画像を解除しました（使用キャラを表示します）');
});

// =========================================================
// GAME 03 ぼこすかタイマンバトル：透過丸ボタン配置自由エディタ
// =========================================================
let editingRagdollLayout = loadRagdollLayout();

function syncRagdollLayoutEditorUI() {
  const preview = document.getElementById('ragdoll-layout-preview');
  const scSl = document.getElementById('slider-rag-btn-scale');
  const scVl = document.getElementById('val-rag-btn-scale');
  const opSl = document.getElementById('slider-rag-btn-opacity');
  const opVl = document.getElementById('val-rag-btn-opacity');
  const scPct = Math.round((editingRagdollLayout.scale || 1) * 100);
  const opPct = Math.round((editingRagdollLayout.opacity || 0.78) * 100);
  if (scSl) {
    scSl.value = String(scPct);
    scSl.style.setProperty('--slider-pct', `${Math.round(((scPct - 70) / 65) * 100)}%`);
  }
  if (scVl) scVl.textContent = `${scPct}%`;
  if (opSl) {
    opSl.value = String(opPct);
    opSl.style.setProperty('--slider-pct', `${Math.round(((opPct - 35) / 60) * 100)}%`);
  }
  if (opVl) opVl.textContent = `${opPct}%`;
  if (preview) {
    preview.style.setProperty('--rag-btn-scale', String(editingRagdollLayout.scale));
    preview.style.setProperty('--rag-btn-opacity', String(editingRagdollLayout.opacity));
    RAGDOLL_BUTTON_KEYS.forEach((k) => {
      const el = preview.querySelector(`[data-drag-key="${k}"]`);
      if (!el) return;
      el.style.left = `${editingRagdollLayout.buttons[k].x}%`;
      el.style.top = `${editingRagdollLayout.buttons[k].y}%`;
    });
  }
  applyRagdollLayoutToDom(editingRagdollLayout);
}

function openRagdollLayoutEditor() {
  editingRagdollLayout = loadRagdollLayout();
  syncRagdollLayoutEditorUI();
  const modal = document.getElementById('ragdoll-layout-editor-modal');
  modal?.classList.remove('hidden');
  resetModalScroll(modal);
  syncBattlePauseState();
}
function closeRagdollLayoutEditor(commit = false) {
  if (commit) {
    editingRagdollLayout = saveRagdollLayout(editingRagdollLayout);
    applyRagdollLayoutToDom(editingRagdollLayout);
    showShareToast('ぼこすかタイマンバトルのボタン配置を保存しました！');
  } else {
    editingRagdollLayout = loadRagdollLayout();
    applyRagdollLayoutToDom(editingRagdollLayout);
  }
  document.getElementById('ragdoll-layout-editor-modal')?.classList.add('hidden');
  syncBattlePauseState();
}

// スマホ縦持ち90°仮想横画面時のモーダル内タッチスクロール＆スライダー座標補正（実機スマホでの操作詰まりを完全解消！）
(() => {
  const isVirtRotatedModal = () =>
    document.body.classList.contains('ragdoll-battle-active') &&
    window.innerWidth <= 859 &&
    window.innerHeight > window.innerWidth;

  const modalIds = ['settings-modal', 'ragdoll-layout-editor-modal', 'context-help-modal', 'guide-modal'];
  modalIds.forEach((id) => {
    const backdrop = document.getElementById(id);
    const card = backdrop?.querySelector('.share-modal-card');
    if (!card) return;

    // 1) 90°回転カード内の縦スクロール（画面上の視覚的上下＝物理clientX方向）を指ドラッグで滑らか制御
    let scrollTouchId = null;
    let lastPhysX = 0;
    card.addEventListener('touchstart', (e) => {
      if (!isVirtRotatedModal() || e.touches.length !== 1) return;
      const tEl = e.target;
      if (tEl && (tEl.closest?.('#ragdoll-layout-preview') || tEl.closest?.('.vol-slider-row') || tEl.tagName === 'INPUT')) return;
      scrollTouchId = e.touches[0].identifier;
      lastPhysX = e.touches[0].clientX;
    }, { passive: true });
    card.addEventListener('touchmove', (e) => {
      if (scrollTouchId === null || !isVirtRotatedModal()) return;
      const t = Array.from(e.touches).find((item) => item.identifier === scrollTouchId);
      if (!t) return;
      const dx = t.clientX - lastPhysX;
      lastPhysX = t.clientX;
      if (Math.abs(dx) > 0.5 && card.scrollHeight > card.clientHeight) {
        // rotate(90deg)では左方向(physX減)が視覚的下、右方向(physX増)が視覚的上
        card.scrollTop += dx;
      }
    }, { passive: true });
    const endScroll = () => { scrollTouchId = null; };
    card.addEventListener('touchend', endScroll, { passive: true });
    card.addEventListener('touchcancel', endScroll, { passive: true });

    // 2) 全モード（90°仮想横画面＋通常横画面＋PC）の <input type="range"> を指・マウスドラッグで確実に滑らか操作！
    card.querySelectorAll('input[type="range"]').forEach((slider) => {
      const applyFromClient = (clientX, clientY) => {
        const rect = slider.getBoundingClientRect();
        const rotated = isVirtRotatedModal();
        const ratio = rotated
          ? Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
          : Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        const min = Number(slider.min || 0);
        const max = Number(slider.max || 100);
        const step = Number(slider.step || 1);
        const raw = min + ratio * (max - min);
        const snapped = Math.round(raw / step) * step;
        const val = String(Math.max(min, Math.min(max, snapped)));
        if (slider.value !== val) {
          slider.value = val;
          slider.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };

      let activePointerId = null;
      let activeTouchId = null;
      const rowHitTarget = slider.closest('.vol-slider-row') || slider;

      const isInsideSliderArea = (e) => {
        if (e.target === slider) return true;
        // 12pxの細いトラックを少し外しても掴みやすいよう、スライダー周辺の帯域もドラッグ受付
        const rect = slider.getBoundingClientRect();
        const pad = 16;
        return (
          e.clientX >= rect.left - pad &&
          e.clientX <= rect.right + pad &&
          e.clientY >= rect.top - pad &&
          e.clientY <= rect.bottom + pad
        );
      };

      const onWindowPointerMove = (e) => {
        if (activePointerId === null || e.pointerId !== activePointerId) return;
        e.preventDefault();
        applyFromClient(e.clientX, e.clientY);
      };
      const stopPointerDrag = (e) => {
        if (activePointerId === null) return;
        if (e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
        activePointerId = null;
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', stopPointerDrag);
        window.removeEventListener('pointercancel', stopPointerDrag);
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      };

      rowHitTarget.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch') return; // タッチは下の専用 non-passive touch ハンドラでスクロール干渉を100%遮断
        if (e.button !== 0 && e.button !== undefined) return;
        if (!isInsideSliderArea(e)) return;
        e.preventDefault();
        e.stopPropagation();
        activePointerId = e.pointerId;
        applyFromClient(e.clientX, e.clientY);
        window.addEventListener('pointermove', onWindowPointerMove, { passive: false });
        window.addEventListener('pointerup', stopPointerDrag);
        window.addEventListener('pointercancel', stopPointerDrag);
      });

      const onWindowTouchMove = (e) => {
        if (activeTouchId === null) return;
        const t = Array.from(e.touches).find((item) => item.identifier === activeTouchId);
        if (!t) return;
        e.preventDefault();
        e.stopPropagation();
        applyFromClient(t.clientX, t.clientY);
      };
      const stopTouchDrag = (e) => {
        if (activeTouchId === null) return;
        if (e && e.changedTouches) {
          const matched = Array.from(e.changedTouches).some((item) => item.identifier === activeTouchId);
          if (!matched) return;
        }
        activeTouchId = null;
        window.removeEventListener('touchmove', onWindowTouchMove);
        window.removeEventListener('touchend', stopTouchDrag);
        window.removeEventListener('touchcancel', stopTouchDrag);
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      };

      rowHitTarget.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        const t = e.touches[0];
        if (!isInsideSliderArea({ target: e.target, clientX: t.clientX, clientY: t.clientY })) return;
        e.preventDefault();
        e.stopPropagation();
        activeTouchId = t.identifier;
        applyFromClient(t.clientX, t.clientY);
        window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
        window.addEventListener('touchend', stopTouchDrag, { passive: true });
        window.addEventListener('touchcancel', stopTouchDrag, { passive: true });
      }, { passive: false });
    });
  });
})();

document.getElementById('btn-open-ragdoll-layout')?.addEventListener('click', openRagdollLayoutEditor);
document.getElementById('btn-close-ragdoll-layout')?.addEventListener('click', () => closeRagdollLayoutEditor(false));
document.getElementById('btn-rag-layout-save')?.addEventListener('click', () => closeRagdollLayoutEditor(true));
document.getElementById('btn-rag-layout-reset')?.addEventListener('click', () => {
  editingRagdollLayout = getDefaultRagdollLayout();
  syncRagdollLayoutEditorUI();
});
document.querySelectorAll('.rlp-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const p = RAGDOLL_LAYOUT_PRESETS[btn.dataset.rlpPreset];
    if (!p) return;
    editingRagdollLayout = {
      scale: p.scale,
      opacity: p.opacity,
      buttons: {
        guard: { ...p.buttons.guard },
        punch: { ...p.buttons.punch },
        kick:  { ...p.buttons.kick },
        sp:    { ...p.buttons.sp }
      }
    };
    syncRagdollLayoutEditorUI();
  });
});
document.getElementById('slider-rag-btn-scale')?.addEventListener('input', (e) => {
  editingRagdollLayout.scale = Math.max(0.7, Math.min(1.35, Number(e.target.value) / 100));
  syncRagdollLayoutEditorUI();
});
document.getElementById('slider-rag-btn-opacity')?.addEventListener('input', (e) => {
  editingRagdollLayout.opacity = Math.max(0.35, Math.min(0.95, Number(e.target.value) / 100));
  syncRagdollLayoutEditorUI();
});
(() => {
  const preview = document.getElementById('ragdoll-layout-preview');
  if (!preview) return;
  let draggingKey = null;
  const updateFromClient = (clientX, clientY) => {
    if (!draggingKey) return;
    const rect = preview.getBoundingClientRect();
    // 縦持ち90°仮想横画面時は rect の縦横が回転しているため、CSS回転を自動補正！
    const isVirtRotated = document.body.classList.contains('ragdoll-battle-active') &&
      window.innerWidth <= 859 && window.innerHeight > window.innerWidth;
    let nx, ny;
    if (isVirtRotated) {
      nx = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
      ny = ((rect.right - clientX) / Math.max(1, rect.width)) * 100;
    } else {
      nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
      ny = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
    }
    editingRagdollLayout.buttons[draggingKey] = {
      x: Math.round(Math.max(7, Math.min(93, nx))),
      y: Math.round(Math.max(20, Math.min(88, ny)))
    };
    syncRagdollLayoutEditorUI();
  };
  preview.querySelectorAll('.rlp-drag-btn').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      draggingKey = btn.dataset.dragKey;
      btn.classList.add('is-dragging');
      preview.setPointerCapture?.(e.pointerId);
      updateFromClient(e.clientX, e.clientY);
    });
  });
  preview.addEventListener('pointermove', (e) => {
    if (!draggingKey) return;
    e.preventDefault();
    updateFromClient(e.clientX, e.clientY);
  });
  const endDrag = () => {
    if (!draggingKey) return;
    preview.querySelectorAll('.rlp-drag-btn.is-dragging').forEach((b) => b.classList.remove('is-dragging'));
    draggingKey = null;
  };
  preview.addEventListener('pointerup', endDrag);
  preview.addEventListener('pointercancel', endDrag);
})();
document.getElementById('btn-close-customize-modal').addEventListener('click', closeCustomizeModal);
document.getElementById('customize-modal').addEventListener('click', (e) => {
  if (e.target.id === 'customize-modal') closeCustomizeModal();
});

document.getElementById('btn-custom-open-deck').addEventListener('click', () => {
  closeCustomizeModal();
  returnScreenFromDeck = 'screen-lobby';
  detailIdx = p1Idx;
  showingHurtPreview = false;
  showScreen('screen-deck');
  renderFullDeckScreen();
});

document.getElementById('btn-custom-open-stamps').addEventListener('click', () => {
  closeCustomizeModal();
  renderStampEditorScreen();
  showScreen('screen-stamps');
});

// =========================================================================
// Phase 1-A: 称号コレクション（モーダル・装備・オンライン同期・解放トースト）
// =========================================================================
let activeTitleCategory = 'all';

function syncTitlesSummaryBadges() {
  const cat = getTitlesCatalog('all');
  const ratio = `${cat.unlockedCount} / ${cat.totalCount}`;
  const miniEl = document.getElementById('customize-titles-count');
  if (miniEl) miniEl.textContent = ratio;
  const modalBadge = document.getElementById('titles-progress-badge');
  if (modalBadge) modalBadge.textContent = ratio;
  if (typeof p2p !== 'undefined' && p2p) {
    p2p.myTitleId = cat.equippedId || '';
  }
}

function notifyNewTitles(newlyUnlocked) {
  if (!Array.isArray(newlyUnlocked) || newlyUnlocked.length === 0) return;
  syncTitlesSummaryBadges();
  const first = newlyUnlocked[0];
  const label = getTitleBadgeText(first.id);
  const msg = newlyUnlocked.length === 1
    ? t(`新称号解放！「${label}」`, `Title Unlocked! "${label}"`)
    : t(`新称号を${newlyUnlocked.length}個解放！「${label}」ほか`, `${newlyUnlocked.length} Titles Unlocked! "${label}" & more`);
  setTimeout(() => showShareToast(msg), 350);
}

function renderTitlesModal() {
  const cat = getTitlesCatalog(activeTitleCategory);
  const ratio = `${cat.unlockedCount} / ${cat.totalCount}`;
  const modalBadge = document.getElementById('titles-progress-badge');
  if (modalBadge) modalBadge.textContent = ratio;
  const miniEl = document.getElementById('customize-titles-count');
  if (miniEl) miniEl.textContent = ratio;

  const eqNameEl = document.getElementById('titles-equipped-name');
  if (eqNameEl) eqNameEl.textContent = cat.equippedLabel || t('なし（表示しない）', 'None (Hidden)');
  const uneqBtn = document.getElementById('btn-unequip-title');
  if (uneqBtn) uneqBtn.disabled = !cat.equippedId;

  document.querySelectorAll('.titles-cat-tab').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.titleCat === activeTitleCategory);
  });

  const grid = document.getElementById('titles-grid');
  if (!grid) return;
  grid.innerHTML = '';

  for (const item of cat.items) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `title-card rarity-${item.rarity}`;
    if (item.equipped) card.classList.add('is-equipped');
    if (item.secretLocked) card.classList.add('is-secret-locked');
    if (!item.unlocked) {
      card.classList.add('is-locked');
      card.disabled = true;
    }

    const top = document.createElement('div');
    top.className = 'title-card-top';
    const rarityEl = document.createElement('span');
    rarityEl.className = `title-rarity-chip rarity-${item.rarity}`;
    rarityEl.textContent = item.secretLocked ? '???' : item.rarityLabel;
    const stateEl = document.createElement('span');
    stateEl.className = 'title-card-state';
    stateEl.textContent = item.equipped
      ? t('装備中', 'Equipped')
      : (item.unlocked ? t('解放済', 'Unlocked') : (item.secretLocked ? t('隠し称号', 'Secret') : t('未解放', 'Locked')));
    top.appendChild(rarityEl);
    top.appendChild(stateEl);

    const nameEl = document.createElement('strong');
    nameEl.className = 'title-card-name';
    nameEl.textContent = item.name;

    const condEl = document.createElement('small');
    condEl.className = 'title-card-cond';
    condEl.textContent = item.cond;

    card.appendChild(top);
    card.appendChild(nameEl);
    card.appendChild(condEl);

    if (item.unlocked) {
      card.addEventListener('click', () => {
        const nextId = item.equipped ? '' : item.id;
        setEquippedTitleId(nextId);
        if (p2p) p2p.sendPlayerTitle(nextId);
        syncTitlesSummaryBadges();
        updateToyboxWaitingRoomUI();
        renderTitlesModal();
        playSE('confirm_big', 0.65);
        showShareToast(
          nextId
            ? t(`肩書きを「${getTitleBadgeText(nextId)}」に装備しました！`, `Equipped title: "${getTitleBadgeText(nextId)}"`)
            : t('肩書きを外しました', 'Title removed')
        );
      });
    }

    grid.appendChild(card);
  }
}

function openTitlesModal() {
  const modal = document.getElementById('titles-modal');
  if (!modal) return;
  applyDomTranslations(modal);
  renderTitlesModal();
  modal.classList.remove('hidden');
  resetModalScroll(modal);
}

function closeTitlesModal() {
  document.getElementById('titles-modal')?.classList.add('hidden');
}

document.getElementById('btn-custom-open-titles')?.addEventListener('click', () => {
  closeCustomizeModal();
  openTitlesModal();
});
document.getElementById('btn-online-open-titles')?.addEventListener('click', () => {
  openTitlesModal();
});
document.getElementById('btn-close-titles-modal')?.addEventListener('click', closeTitlesModal);
document.getElementById('titles-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'titles-modal') closeTitlesModal();
});
document.getElementById('btn-unequip-title')?.addEventListener('click', () => {
  setEquippedTitleId('');
  if (p2p) p2p.sendPlayerTitle('');
  syncTitlesSummaryBadges();
  updateToyboxWaitingRoomUI();
  renderTitlesModal();
  playSE('cursor', 0.6);
  showShareToast(t('肩書きを外しました', 'Title removed'));
});
document.querySelectorAll('.titles-cat-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activeTitleCategory = tab.dataset.titleCat || 'all';
    playSE('cursor', 0.5);
    renderTitlesModal();
  });
});

evaluateAndUnlockTitles({ type: 'sync_records', records: loadRecords() });
syncTitlesSummaryBadges();

document.getElementById('btn-stamps-back').addEventListener('click', () => {
  updateLobbyCounts();
  showScreen('screen-lobby');
});

document.getElementById('btn-stamps-save').addEventListener('click', () => {
  saveCustomStamps();
  syncBattleStampButtonsUI();
  playSE('confirm_big', 0.85);
  showShareToast('対戦スタンプを保存しました！');
});

document.getElementById('btn-stamps-reset').addEventListener('click', () => {
  customStamps = sanitizeStamps(DEFAULT_STAMPS);
  saveCustomStamps();
  syncBattleStampButtonsUI();
  renderStampEditorScreen();
  showShareToast('対戦スタンプを初期設定に戻しました！');
});

// =========================================================
// ③ 各遊び専用画面（ルール＆ストック選択＆キャラ選択）
// =========================================================
document.querySelectorAll('.win-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    ohajikiTargetWins = Math.max(1, Math.min(5, Number(btn.dataset.wins) || 3));
    syncRuleButtonsUI();
  });
});

document.querySelectorAll('.density-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const d = btn.dataset.density;
    if (!GIMMICK_PRESETS[d]) return;
    ohajikiGimmickDensity = d;
    syncRuleButtonsUI();
  });
});

document.querySelectorAll('.stage-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const st = btn.dataset.stage;
    ohajikiStageTheme = (st === 'ice' || st === 'stone') ? st : 'standard';
    syncRuleButtonsUI();
  });
});

document.querySelectorAll('.bigmode-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const sz = btn.dataset.sizemode;
    ohajikiSizeMode = (sz === 'mini' || sz === 'big') ? sz : 'normal';
    syncRuleButtonsUI();
  });
});

document.querySelectorAll('.cpu-diff-opt-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const d = btn.dataset.cpudiff;
    ohajikiCpuDifficulty = (d === 'weak' || d === 'strong') ? d : 'normal';
    try { localStorage.setItem(CPU_DIFF_STORAGE_KEY, ohajikiCpuDifficulty); } catch (_) {}
    syncRuleButtonsUI();
  });
});

// バランスタワールール選択イベント
document.getElementById('btn-bridge-reset-std')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  bridgeStageMode = 'standard';
  bridgeSizeMode = 'normal';
  bridgeWindMode = 'off';
  bridgeTurnSec = 20;
  syncRuleButtonsUI();
});
document.querySelectorAll('.bridge-stage-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = btn.dataset.bstage;
    bridgeStageMode = (v === 'narrow' || v === 'seesaw') ? v : 'standard';
    syncRuleButtonsUI();
  });
});
document.querySelectorAll('.bridge-size-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = btn.dataset.bsize;
    bridgeSizeMode = (v === 'mini' || v === 'big') ? v : 'normal';
    syncRuleButtonsUI();
  });
});
document.querySelectorAll('.bridge-wind-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = btn.dataset.bwind;
    bridgeWindMode = (v === 'always' || v === 'late') ? v : 'off';
    syncRuleButtonsUI();
  });
});
document.querySelectorAll('.bridge-time-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = Number(btn.dataset.btime);
    bridgeTurnSec = (v === 30 || v === 0) ? v : 20;
    syncRuleButtonsUI();
  });
});

// GAME 03 ぼこすかタイマンバトルルール選択イベント
document.getElementById('btn-ragdoll-reset-std')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  ragdollTargetWins = 2;
  ragdollStageMode = 'standard';
  syncRuleButtonsUI();
});
document.querySelectorAll('.rag-wins-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    ragdollTargetWins = Math.max(1, Math.min(3, Number(btn.dataset.rwins) || 2));
    syncRuleButtonsUI();
  });
});
document.querySelectorAll('.rag-stage-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = btn.dataset.rstage;
    ragdollStageMode = v === 'ice' ? 'ice' : 'standard';
    syncRuleButtonsUI();
  });
});

// GAME 04 カベ穴ルール選択イベント（v14.2: 出題コース＆ライフ数）
document.getElementById('btn-wallhole-reset-std')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  wallholeCourse = 'mix';
  wallholeLives = 3;
  syncRuleButtonsUI();
});
document.querySelectorAll('.wh-course-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const v = btn.dataset.whcourse;
    wallholeCourse = (v === 'silhouette' || v === 'action') ? v : 'mix';
    syncRuleButtonsUI();
  });
});
document.querySelectorAll('.wh-lives-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    const lv = Number(btn.dataset.whlives);
    wallholeLives = [1, 3, 5].includes(lv) ? lv : 3;
    syncRuleButtonsUI();
  });
});

// GAME 05 ぞろぞろニセモノかくれんぼルール選択イベント（カオス大群は今後アップデート予定のため一時廃止）
document.getElementById('btn-findclone-reset-std')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  findcloneTargetWins = 3;
  findcloneCrowd = 'normal';
  syncRuleButtonsUI();
});
document.querySelectorAll('.fc-wins-opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (isOnlineGuest()) return;
    findcloneTargetWins = Math.max(2, Math.min(5, Number(btn.dataset.fcwins) || 3));
    syncRuleButtonsUI();
  });
});

document.getElementById('btn-toggle-streamer-counter')?.addEventListener('click', () => {
  streamerStreakState.enabled = !streamerStreakState.enabled;
  saveStreamerStreakState();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
});
document.getElementById('btn-streak-minus')?.addEventListener('click', () => {
  streamerStreakState.count = Math.max(0, streamerStreakState.count - 1);
  saveStreamerStreakState();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
});
document.getElementById('btn-streak-plus')?.addEventListener('click', () => {
  streamerStreakState.count += 1;
  saveStreamerStreakState();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
});
document.getElementById('btn-streak-reset')?.addEventListener('click', () => {
  streamerStreakState.count = 0;
  saveStreamerStreakState();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  showShareToast('通算人斬りカウンターを 0 にリセットしました！');
});

function handleP1NameInput(val) {
  userNames.p1 = String(val || '').slice(0, 6);
  saveUsernames();
  syncUsernameInputsUI();
  syncProfileAvatarUI();
  syncBattleStampButtonsUI();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  if (p2p.isOnline()) p2p.sendPlayerName(userNames.p1);
  const slotTab1 = document.getElementById('slot-tab-p1');
  if (slotTab1) slotTab1.textContent = 'あなた';
}

document.getElementById('profile-p1-username')?.addEventListener('input', (e) => handleP1NameInput(e.target.value));
const commitProfileUsername = () => {
  const inp = document.getElementById('profile-p1-username');
  if (!inp) return;
  const trimmed = String(inp.value || '').trim().slice(0, 6) || 'プレイヤー1';
  handleP1NameInput(trimmed);
  inp.value = userNames.p1;
  inp.blur();
  playSE('confirm_big', 0.86);
  showShareToast(`プレイヤー名を「${userNames.p1}」に決定しました！`);
};
document.getElementById('btn-profile-save-username')?.addEventListener('click', commitProfileUsername);
document.getElementById('profile-p1-username')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitProfileUsername();
  }
});

document.getElementById('prep-p2-username').addEventListener('input', (e) => {
  userNames.p2 = String(e.target.value || '').slice(0, 6);
  saveUsernames();
  syncUsernameInputsUI();
  syncProfileAvatarUI();
  syncBattleStampButtonsUI();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
});
document.getElementById('prep-p2-username').addEventListener('click', (e) => e.stopPropagation());

function renderGamePrepScreen() {
  const info = GAME_INFO[selectedGame] || GAME_INFO.ohajiki;
  // 準備画面のうちに該当バトルBGMをWeb Audio先読みデコードしておき、試合開始時の0msノイズレス再生を保証
  preloadBgmTrack(selectedGame === 'gp' ? 'ohajiki' : selectedGame);
  document.getElementById('prep-game-num').textContent = info.num;
  document.getElementById('prep-game-title').textContent = translateDynamicText(info.title);
  document.getElementById('prep-game-img').src = info.img;
  const prepRuleEl = document.getElementById('prep-rule-text');
  if (prepRuleEl) {
    // 画面をすっきり保つため1行要約のみ表示（詳細なルール・図解・操作方法は枠右上「？」へ集約）
    const enPrepRules = {
      ohajiki: 'Break outer cushion walls & knock your rival out of the ring! Bounce off walls & bumpers for BANK HIT! bonus.',
      bridge: 'Take turns rotating & dropping pose cutouts to stack higher! Topple the tower and you lose.',
      ragdoll: 'Fast 1v1 physics brawler! Master Light > Heavy > Guard, hold for Uppercut & Throw, and unleash Type SP!',
      wallhole: 'Move, jump, and rotate 45° to slip through incoming 3D walls, hurdles, and sharks without splashing!',
      findclone: 'Spot and tap the ONE real target hidden inside a chaotic crowd of disguised clones!',
      grandprix: 'Compete across 3 or all 5 party events in a row to win the Grand Prix crown!'
    };
    prepRuleEl.textContent = isEn() ? (enPrepRules[selectedGame] || translateDynamicText(info.rule)) : info.rule;
  }
  const prepTipEl = document.getElementById('prep-tip-text');
  if (prepTipEl) prepTipEl.textContent = info.tip;

  // 画面へ入る／戻るたびにプルダウン（ルール詳細）を毎回閉じた状態へ戻す
  const detailAcc = document.getElementById('ohajiki-detail-accordion');
  if (detailAcc) {
    detailAcc.open = false;
  }
  const bridgeAcc = document.getElementById('bridge-detail-accordion');
  if (bridgeAcc) {
    bridgeAcc.open = false;
  }
  const ragdollAcc = document.getElementById('ragdoll-detail-accordion');
  if (ragdollAcc) ragdollAcc.open = false;
  const whAcc = document.getElementById('wallhole-detail-accordion');
  if (whAcc) whAcc.open = false;
  const fcAcc = document.getElementById('findclone-detail-accordion');
  if (fcAcc) fcAcc.open = false;

  // Show rule pickers matching the selected game (GP uses standard rules across all events)
  document.getElementById('ohajiki-rule-picker').classList.toggle(
    'hidden',
    selectedGame !== 'ohajiki'
  );
  document.getElementById('bridge-rule-picker')?.classList.toggle(
    'hidden',
    selectedGame !== 'bridge'
  );
  document.getElementById('ragdoll-rule-picker')?.classList.toggle(
    'hidden',
    selectedGame !== 'ragdoll'
  );
  document.getElementById('wallhole-rule-picker')?.classList.toggle(
    'hidden',
    selectedGame !== 'wallhole'
  );
  document.getElementById('findclone-rule-picker')?.classList.toggle(
    'hidden',
    selectedGame !== 'findclone'
  );
  document.getElementById('gp-rule-picker')?.classList.toggle(
    'hidden',
    selectedGame !== 'grandprix'
  );
  syncGpRankPrepUI();

  const isOnline = playMode === 'multi' && p2p.isOnline();
  document.getElementById('prep-playmode-badge').textContent =
    playMode === 'single'
      ? t('シングル（VS CPU）', 'Single (VS CPU)')
      : isOnline
        ? t(`オンライン（ルーム ${p2p.roomCode}）`, `Online (Room ${p2p.roomCode})`)
        : t('オンライン（未接続）', 'Online (Not Connected)');

  const onlineBtn = document.getElementById('btn-prep-online');
  onlineBtn?.classList.toggle('hidden', ONLINE_COMING_SOON || playMode !== 'multi');

  syncRuleButtonsUI();

  const ctrlList = document.getElementById('prep-controls-list');
  if (ctrlList) {
    ctrlList.innerHTML = '';
    info.controls.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'ctrl-item-illustrated';
      row.innerHTML = `
        <div class="ctrl-illus-box">${c.svg || ''}</div>
        <div class="ctrl-text-col">
          <span class="ctrl-key">${c.key}</span>
          <span class="ctrl-desc-txt">${c.desc}</span>
        </div>
      `;
      ctrlList.appendChild(row);
    });
  }

  const fillFighterGraph = (prefix, fighter) => {
    const st = fighter.stats || { weight: 68, power: 68, speed: 67, spin: 67 };
    document.getElementById(`${prefix}-bar-weight`).style.width = `${st.weight}%`;
    document.getElementById(`${prefix}-bar-power`).style.width = `${st.power}%`;
    document.getElementById(`${prefix}-bar-speed`).style.width = `${st.speed}%`;
    document.getElementById(`${prefix}-bar-spin`).style.width = `${st.spin}%`;
    document.getElementById(`${prefix}-val-weight`).textContent = st.weight;
    document.getElementById(`${prefix}-val-power`).textContent = st.power;
    document.getElementById(`${prefix}-val-speed`).textContent = st.speed;
    document.getElementById(`${prefix}-val-spin`).textContent = st.spin;
    const spBadge = document.getElementById(`${prefix}-sp-type-badge`);
    if (spBadge) {
      if (selectedGame === 'ragdoll') {
        const ragProf = getRagdollSpProfile(fighter);
        const regCount = ACTION_POSE_KEYS.filter((k) => Boolean(fighter.actionDataUrls?.[k] || fighter.actionImgs?.[k])).length;
        const poseNote = regCount > 0 ? t(`・技写真${regCount}/6`, ` · ${regCount}/6 Poses`) : '';
        spBadge.innerHTML = `<span class="sp-dot" style="background:${ragProf.color}"></span><span class="sp-btxt">${translateDynamicText(`必殺：${ragProf.short}`)}${poseNote}</span>`;
        spBadge.title = `【${ragProf.statLabel}】特性：${ragProf.passiveDesc} ／ SP：${ragProf.name}（${ragProf.spDesc}）`;
      } else if (selectedGame === 'ohajiki') {
        const spProf = getFighterSpProfile(fighter);
        spBadge.innerHTML = `<span class="sp-dot" style="background:${spProf.color}"></span><span class="sp-btxt">${translateDynamicText(`必殺：${spProf.short}`)}</span>`;
        spBadge.title = `【${spProf.statLabel}】${spProf.name}：${spProf.desc}`;
      } else {
        const spProf = getFighterSpProfile(fighter);
        spBadge.innerHTML = `<span class="sp-dot" style="background:${spProf.color}"></span><span class="sp-btxt">${t('タイプ：', 'Type: ')}${spProf.statLabel}</span>`;
        spBadge.title = `一番高い能力値タイプ：${spProf.statLabel}`;
      }
    }
  };

  const f1 = getP1Fighter();
  const f2 = getP2Fighter();
  if (f1 && f2) {
    applyFighterPreview(f1, document.getElementById('prep-p1-img'));
    applyFighterPreview(f2, document.getElementById('prep-p2-img'));
    document.getElementById('prep-p1-name').textContent = f1.title;
    document.getElementById('prep-p2-name').textContent = f2.title;
    fillFighterGraph('p1', f1);
    fillFighterGraph('p2', f2);
  }

  syncUsernameInputsUI();
  syncProfileAvatarUI();
  syncBattleStampButtonsUI();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();
  const isLocal2P = false;
  const p2TagEl = document.getElementById('prep-p2-tag');
  const p2InputEl = document.getElementById('prep-p2-username');
  p2InputEl.classList.toggle('hidden', true);
  p2TagEl.classList.toggle('hidden', false);
  p2TagEl.textContent = playMode === 'single'
    ? 'CPU'
    : (isOnline ? formatPlayerDisplayName(p2p.remotePlayerName, t('ゲスト2P', 'Guest 2P')) : t('相手待機中', 'Waiting'));

  const tabP1 = document.getElementById('slot-tab-p1');
  const tabP2 = document.getElementById('slot-tab-p2');
  if (playMode !== 'single') editingSlot = 'p1';
  tabP1.textContent = t('あなた', 'You');
  tabP2.style.display = playMode === 'single' ? 'block' : 'none';
  tabP2.textContent = 'CPU';
  tabP1.classList.toggle('active', editingSlot === 'p1');
  tabP2.classList.toggle('active', editingSlot === 'p2');
  document.getElementById('matchup-box-p1').classList.toggle('active-slot', editingSlot === 'p1');
  document.getElementById('matchup-box-p2').classList.toggle('active-slot', editingSlot === 'p2');

  const isBridgePrep = selectedGame === 'bridge';
  const isFindclonePrep = selectedGame === 'findclone';
  const isRosterPrep = !isOnline && (isBridgePrep || isFindclonePrep);
  const vsHeaderTitle = document.getElementById('prep-vs-header-title');
  const slotTabsWrap = document.getElementById('prep-slot-tabs');
  const matchupStageEl = document.getElementById('prep-matchup-stage');
  const bridgeRosterStageEl = document.getElementById('bridge-roster-stage');
  const rosterSubEl = document.getElementById('bridge-roster-sub');
  const pickerLabelEl = document.getElementById('prep-picker-label');
  const prepHelpBtn = document.querySelector('#screen-game-prep .mp-select-panel > .ctx-help-btn');

  if (vsHeaderTitle) {
    vsHeaderTitle.textContent = isBridgePrep
      ? t('降ってくるキャラをえらぶ（最大5体）', 'Select Dropping Fighters (Max 5)')
      : isFindclonePrep
        ? t('お題＆群衆キャラをえらぶ（最大5体）', 'Select Target & Crowd Fighters (Max 5)')
        : t('出場するキャラをデッキからえらぶ', 'Select Fighter from Deck');
  }
  if (rosterSubEl) {
    rosterSubEl.textContent = isFindclonePrep
      ? t('選んだキャラからお題がランダム出題＆みんなで群衆に乱入！', 'Random target picked each round & all join the crowd!')
      : t('選んだキャラがランダム順で降ってきます', 'Selected fighters drop in random order');
  }
  slotTabsWrap?.classList.toggle('hidden', isRosterPrep);
  matchupStageEl?.classList.toggle('hidden', isRosterPrep);
  bridgeRosterStageEl?.classList.toggle('hidden', !isRosterPrep);
  if (pickerLabelEl) {
    pickerLabelEl.textContent = isRosterPrep
      ? t('マイキャラデッキ（タップで1〜5体ピック）', 'My Fighter Deck (Pick 1–5)')
      : t('マイキャラデッキ（タップでセット）', 'My Fighter Deck (Tap to Equip)');
  }
  if (prepHelpBtn) {
    prepHelpBtn.dataset.helpTopic = isBridgePrep ? 'bridge_pick' : 'params';
    prepHelpBtn.title = isBridgePrep
      ? t('バランスタワーのキャラ選択・ポーズ物理の説明を見る', 'Learn about Wobble Tower roster & pose physics')
      : t('キャラパラメータの意味を見る', 'Learn about fighter stats');
  }

  const grid = document.getElementById('prep-deck-grid');
  grid.innerHTML = '';

  if (isRosterPrep) {
    if (isFindclonePrep) syncFindclonePickedIds();
    else syncBridgePickedIds();
    const isOmakase = isFindclonePrep ? (findclonePickMode === 'omakase') : (bridgePickMode === 'omakase');
    const pickedIds = isFindclonePrep ? findclonePickedIds : bridgePickedIds;
    const setPickedIds = (next) => {
      if (isFindclonePrep) findclonePickedIds = next;
      else bridgePickedIds = next;
    };
    const setPickMode = (nextMode) => {
      if (isFindclonePrep) findclonePickMode = nextMode;
      else bridgePickMode = nextMode;
    };
    const statusEl = document.getElementById('bridge-roster-status');
    const slotsEl = document.getElementById('bridge-roster-slots');

    if (statusEl) {
      statusEl.textContent = isOmakase
        ? t(`おまかせ中（デッキ全${deck.length}体）`, `AUTO ALL (${deck.length} fighters)`)
        : t(`${pickedIds.length} / ${MAX_BRIDGE_PICK}体 選択中`, `${pickedIds.length} / ${MAX_BRIDGE_PICK} Selected`);
    }

    if (slotsEl) {
      slotsEl.innerHTML = '';
      if (isOmakase) {
        const banner = document.createElement('div');
        banner.className = 'bridge-omakase-banner';
        banner.innerHTML = isFindclonePrep
          ? t(
            `<strong>おまかせ（全${deck.length}体）</strong><span>マイキャラデッキ全員から毎ラウンドランダムでお題出題＆全員で群衆に紛れ込みます！個別タップで最大5体ピックへ切替</span>`,
            `<strong>AUTO ALL (${deck.length} fighters)</strong><span>Every round picks a random target from your full deck while everyone joins the crowd! Tap a fighter below to pick up to 5.</span>`
          )
          : t(
            `<strong>おまかせ（全${deck.length}体）</strong><span>マイキャラデッキ全員から完全ランダム（同じキャラ連続あり）で降ってきます！個別キャラをタップすると最大5体ピックへ切替できます</span>`,
            `<strong>AUTO ALL (${deck.length} fighters)</strong><span>Drops completely randomly (repeats allowed) from your full deck! Tap a fighter below to pick up to 5.</span>`
          );
        slotsEl.appendChild(banner);
      } else {
        for (let s = 0; s < MAX_BRIDGE_PICK; s++) {
          const fid = pickedIds[s];
          const fighter = fid ? deck.find((f) => f.id === fid) : null;
          const slot = document.createElement('button');
          slot.type = 'button';
          slot.className = `bridge-slot-card ${fighter ? 'filled' : 'empty'}`;
          if (fighter) {
            slot.title = t(`タップで外す：${fighter.title}`, `Tap to remove: ${fighter.title}`);
            const num = document.createElement('span');
            num.className = 'bridge-slot-num';
            num.textContent = String(s + 1);
            const img = document.createElement('img');
            img.alt = fighter.title;
            img.draggable = false;
            applyFighterPreview(fighter, img);
            const nm = document.createElement('small');
            nm.textContent = fighter.title;
            slot.appendChild(num);
            slot.appendChild(img);
            slot.appendChild(nm);
            slot.addEventListener('click', () => {
              if (pickedIds.length <= 1) {
                playSE('buzz', 0.65);
                showShareToast(t('最低1体は選んでください（全キャラなら「おまかせ」！）', 'Pick at least 1 fighter (or choose AUTO ALL!)'));
                return;
              }
              playSE('cancel', 0.72);
              setPickedIds(pickedIds.filter((id) => id !== fighter.id));
              renderGamePrepScreen();
            });
          } else {
            slot.disabled = true;
            slot.innerHTML = `<span class="bridge-slot-plus">+</span><small>${t(`空き枠${s + 1}`, `Slot ${s + 1}`)}</small>`;
          }
          slotsEl.appendChild(slot);
        }
      }
    }

    // タイル1：「おまかせ」（デッキ全キャラランダム）トグルボタン
    const omakaseItem = document.createElement('button');
    omakaseItem.type = 'button';
    omakaseItem.id = 'btn-prep-bridge-omakase';
    omakaseItem.className = `deck-pick-item deck-pick-random ${isOmakase ? 'picked-omakase' : ''}`;
    omakaseItem.innerHTML = `<div class="random-q-badge">ALL</div><span>${t('おまかせ', 'AUTO')}</span>`;
    omakaseItem.addEventListener('click', () => {
      playSE('pop', 0.85);
      setPickMode(isOmakase ? 'custom' : 'omakase');
      if (isFindclonePrep) syncFindclonePickedIds();
      else syncBridgePickedIds();
      renderGamePrepScreen();
    });
    grid.appendChild(omakaseItem);

    // デッキ一覧タイル（最大5体自由ピック）
    deck.forEach((f) => {
      const pickOrder = pickedIds.indexOf(f.id);
      const isPicked = !isOmakase && pickOrder >= 0;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `deck-pick-item ${isPicked ? 'picked-bridge' : ''} ${isOmakase ? 'in-omakase' : ''}`;

      if (isPicked) {
        const badge = document.createElement('i');
        badge.className = 'bridge-pick-badge';
        badge.textContent = `✓${pickOrder + 1}`;
        item.appendChild(badge);
      }

      const thumb = document.createElement('img');
      thumb.alt = f.title;
      thumb.draggable = false;
      applyFighterPreview(f, thumb);
      const lb = document.createElement('span');
      lb.textContent = f.title;
      item.appendChild(thumb);
      item.appendChild(lb);

      item.addEventListener('click', () => {
        if (isOmakase) {
          // おまかせ中から個別タップしたら自由ピックモードへ即切替！
          playSE('cursor', 0.8);
          setPickMode('custom');
          setPickedIds([f.id]);
          renderGamePrepScreen();
          return;
        }
        const curList = isFindclonePrep ? findclonePickedIds : bridgePickedIds;
        const curIdx = curList.indexOf(f.id);
        if (curIdx >= 0) {
          if (curList.length <= 1) {
            playSE('buzz', 0.65);
            showShareToast(t('最低1体は選んでください（全キャラなら「おまかせ」！）', 'Pick at least 1 fighter (or choose AUTO ALL!)'));
            return;
          }
          playSE('cancel', 0.72);
          curList.splice(curIdx, 1);
        } else {
          if (curList.length >= MAX_BRIDGE_PICK) {
            playSE('buzz', 0.65);
            showShareToast(t(`最大${MAX_BRIDGE_PICK}体まで！枠を空けるか「おまかせ」を使ってね`, `Max ${MAX_BRIDGE_PICK} fighters! Remove one or use AUTO ALL.`));
            return;
          }
          playSE('cursor', 0.82);
          curList.push(f.id);
        }
        renderGamePrepScreen();
      });
      grid.appendChild(item);
    });
    return;
  }

  // B-7: Mario Party Jamboree風「ランダム（？）」専用クイック選択タイル！
  if (deck.length >= 2) {
    const randItem = document.createElement('button');
    randItem.type = 'button';
    randItem.id = 'btn-prep-random-fighter';
    randItem.className = 'deck-pick-item deck-pick-random';
    randItem.innerHTML = `<div class="random-q-badge">?</div><span>${t('ランダム', 'Random')}</span>`;
    randItem.addEventListener('click', () => {
      playSE('pop', 0.85);
      const curIdx = editingSlot === 'p1' ? p1Idx : p2Idx;
      let nextIdx = Math.floor(Math.random() * deck.length);
      if (nextIdx === curIdx) nextIdx = (curIdx + 1 + Math.floor(Math.random() * (deck.length - 1))) % deck.length;
      if (editingSlot === 'p1') {
        p1Idx = nextIdx;
        if (p2p.isOnline()) p2p.sendFighter(getP1Fighter(), userNames.p1);
        if (isOnlineGuest() && onlineGuestReady) {
          onlineGuestReady = false;
          p2p.sendGuestReady(false);
        }
      } else {
        p2Idx = nextIdx;
      }
      renderGamePrepScreen();
      const targetImg = document.getElementById(editingSlot === 'p1' ? 'prep-p1-img' : 'prep-p2-img');
      if (targetImg) gsap.fromTo(targetImg, { scale: 0.72, rotation: -8 }, { scale: 1, rotation: 0, duration: 0.34, ease: 'back.out(2.2)' });
    });
    grid.appendChild(randItem);
  }

  deck.forEach((f, idx) => {
    const item = document.createElement('button');
    const isP1 = idx === p1Idx;
    const isP2 = !isOnline && idx === p2Idx;
    item.className = `deck-pick-item ${editingSlot === 'p1' && isP1 ? 'picked-p1' : ''} ${editingSlot === 'p2' && isP2 ? 'picked-p2' : ''}`;

    const thumb = document.createElement('img');
    thumb.alt = f.title;
    thumb.draggable = false;
    applyFighterPreview(f, thumb);
    const lb = document.createElement('span');
    lb.textContent = f.title;
    item.appendChild(thumb);
    item.appendChild(lb);

    item.addEventListener('click', () => {
      playSE('cursor', 0.78);
      if (editingSlot === 'p1') {
        p1Idx = idx;
        if (p2p.isOnline()) p2p.sendFighter(getP1Fighter(), userNames.p1);
        if (isOnlineGuest() && onlineGuestReady) {
          onlineGuestReady = false;
          p2p.sendGuestReady(false);
        }
      } else {
        p2Idx = idx;
      }
      renderGamePrepScreen();
    });
    grid.appendChild(item);
  });
}

document.getElementById('slot-tab-p1').addEventListener('click', () => { editingSlot = 'p1'; renderGamePrepScreen(); });
document.getElementById('slot-tab-p2').addEventListener('click', () => { editingSlot = 'p2'; renderGamePrepScreen(); });
document.getElementById('matchup-box-p1').addEventListener('click', () => { editingSlot = 'p1'; renderGamePrepScreen(); });
document.getElementById('matchup-box-p2').addEventListener('click', () => {
  if (!(playMode === 'multi' && p2p.isOnline())) { editingSlot = 'p2'; renderGamePrepScreen(); }
});

document.getElementById('btn-prep-back').addEventListener('click', () => {
  updateLobbyCounts();
  showScreen('screen-lobby');
  if (isOnlineHost()) {
    broadcastHostLobbyState('lobby');
  }
});

document.getElementById('btn-prep-make-new').addEventListener('click', () => {
  returnScreenFromDeck = 'screen-game-prep';
  detailIdx = (editingSlot === 'p2' && !p2p.isOnline()) ? p2Idx : p1Idx;
  showingHurtPreview = false;
  showScreen('screen-deck');
  renderFullDeckScreen();
});

document.getElementById('btn-prep-online')?.addEventListener('click', () => {
  returnScreenFromOnline = 'screen-game-prep';
  updateToyboxWaitingRoomUI();
  syncSafeModeUI();
  showScreen('screen-online');
});

// =========================================================
// デッキ一覧画面 (#screen-deck) ＋ ドラフト編集（元に戻す／変更を保存）＆ゲーム内確認モーダル
// =========================================================
const deckSavedSnapshots = new Map(); // fighterId -> deep snapshot before unsaved edits
const deckDirtyIds = new Set();       // fighterId with pending unsaved changes
let pendingDeckConfirmCb = null;

function snapshotFighterForDeck(f) {
  if (!f) return null;
  return {
    title: f.title,
    dataUrl: f.dataUrl,
    img: f.img || null,
    canvas: f.canvas || null,
    cleanDataUrl: f.cleanDataUrl,
    cleanImg: f.cleanImg || null,
    cleanCanvas: f.cleanCanvas || null,
    hurtDataUrl: f.hurtDataUrl || null,
    hurtImg: f.hurtImg || null,
    hurtCanvas: f.hurtCanvas || null,
    cleanHurtDataUrl: f.cleanHurtDataUrl || null,
    cleanHurtImg: f.cleanHurtImg || null,
    cleanHurtCanvas: f.cleanHurtCanvas || null,
    stats: f.stats ? { ...f.stats } : null,
    hull: Array.isArray(f.hull) ? f.hull.map((pt) => ({ ...pt })) : null,
    poseReason: f.poseReason,
    faceBox: f.faceBox ? { ...f.faceBox } : null,
    censorMeta: f.censorMeta ? { ...f.censorMeta } : null,
    quips: f.quips ? { ...f.quips } : null,
    actionDataUrls: f.actionDataUrls ? { ...f.actionDataUrls } : {},
    actionImgs: f.actionImgs ? { ...f.actionImgs } : {}
  };
}

function restoreFighterFromSnapshot(target, snap) {
  if (!target || !snap) return;
  target.title = snap.title;
  target.dataUrl = snap.dataUrl;
  target.img = snap.img;
  target.canvas = snap.canvas;
  target.cleanDataUrl = snap.cleanDataUrl;
  target.cleanImg = snap.cleanImg;
  target.cleanCanvas = snap.cleanCanvas;
  target.hurtDataUrl = snap.hurtDataUrl;
  target.hurtImg = snap.hurtImg;
  target.hurtCanvas = snap.hurtCanvas;
  target.cleanHurtDataUrl = snap.cleanHurtDataUrl;
  target.cleanHurtImg = snap.cleanHurtImg;
  target.cleanHurtCanvas = snap.cleanHurtCanvas;
  target.stats = snap.stats ? { ...snap.stats } : target.stats;
  target.hull = Array.isArray(snap.hull) ? snap.hull.map((pt) => ({ ...pt })) : target.hull;
  target.poseReason = snap.poseReason;
  target.faceBox = snap.faceBox ? { ...snap.faceBox } : null;
  target.censorMeta = snap.censorMeta ? { ...snap.censorMeta } : null;
  target.quips = snap.quips ? { ...snap.quips } : null;
  target.actionDataUrls = snap.actionDataUrls ? { ...snap.actionDataUrls } : {};
  target.actionImgs = snap.actionImgs ? { ...snap.actionImgs } : {};
}

function ensureDeckBaseline(target) {
  if (!target || !target.id) return;
  if (!deckSavedSnapshots.has(target.id)) {
    deckSavedSnapshots.set(target.id, snapshotFighterForDeck(target));
  }
}

function isCurrentDeckFighterDirty() {
  const target = deck[detailIdx];
  return Boolean(target && target.id && deckDirtyIds.has(target.id));
}

function syncDeckDirtyUI() {
  const dirty = isCurrentDeckFighterDirty();
  const banner = document.getElementById('deck-dirty-banner');
  const revertBtn = document.getElementById('btn-deck-revert');
  const saveBtn = document.getElementById('btn-deck-save');
  if (banner) banner.classList.toggle('hidden', !dirty);
  if (revertBtn) revertBtn.disabled = !dirty;
  if (saveBtn) saveBtn.disabled = !dirty;
}

function markDeckTargetDirty(target) {
  if (!target || !target.id) return;
  deckDirtyIds.add(target.id);
  syncDeckDirtyUI();
}

function openDeckConfirmModal({ title = '確認', message = '本当に実行しますか？', okLabel = '実行する', okTone = 'pink', onConfirm = null }) {
  const modal = document.getElementById('deck-confirm-modal');
  const titleEl = document.getElementById('deck-confirm-title');
  const msgEl = document.getElementById('deck-confirm-msg');
  const okBtn = document.getElementById('btn-deck-confirm-ok');
  const okLbl = document.getElementById('deck-confirm-ok-label');
  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (okLbl) okLbl.textContent = okLabel;
  if (okBtn) {
    okBtn.classList.remove('btn-pink', 'btn-green', 'btn-orange', 'btn-blue');
    okBtn.classList.add(okTone === 'green' ? 'btn-green' : (okTone === 'orange' ? 'btn-orange' : 'btn-pink'));
  }
  pendingDeckConfirmCb = typeof onConfirm === 'function' ? onConfirm : null;
  modal?.classList.remove('hidden');
}

function closeDeckConfirmModal() {
  pendingDeckConfirmCb = null;
  document.getElementById('deck-confirm-modal')?.classList.add('hidden');
}

function guardUnsavedDeckNavigation(onProceed) {
  const target = deck[detailIdx];
  if (!target || !deckDirtyIds.has(target.id)) {
    onProceed();
    return;
  }
  openDeckConfirmModal({
    title: '未保存の変更があります',
    message: `「${target.title}」の変更がまだ保存されていません。\n変更を破棄して移動してもよろしいですか？`,
    okLabel: '破棄して移動',
    okTone: 'pink',
    onConfirm: () => {
      const snap = deckSavedSnapshots.get(target.id);
      if (snap) restoreFighterFromSnapshot(target, snap);
      deckDirtyIds.delete(target.id);
      showingHurtPreview = false;
      onProceed();
    }
  });
}

document.getElementById('btn-close-deck-confirm')?.addEventListener('click', closeDeckConfirmModal);
document.getElementById('btn-deck-confirm-cancel')?.addEventListener('click', closeDeckConfirmModal);
document.getElementById('deck-confirm-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'deck-confirm-modal') closeDeckConfirmModal();
});
document.getElementById('btn-deck-confirm-ok')?.addEventListener('click', async () => {
  const cb = pendingDeckConfirmCb;
  closeDeckConfirmModal();
  if (cb) await cb();
});

// =========================================================
// 16体満杯時「入れ替えるキャラを選んで上書き」モーダル (#deck-replace-modal)
// =========================================================
let deckReplaceState = null; // { incomingFighters, needCount, freeSlots, selectedIndices: Set<number>, onResolved }

function closeDeckReplaceModal() {
  deckReplaceState = null;
  document.getElementById('deck-replace-modal')?.classList.add('hidden');
}

function renderDeckReplaceModalUI() {
  const st = deckReplaceState;
  if (!st) return;
  const grid = document.getElementById('deck-replace-grid');
  const progEl = document.getElementById('deck-replace-progress');
  const confirmBtn = document.getElementById('btn-deck-replace-confirm');
  const confirmLbl = document.getElementById('deck-replace-confirm-label');
  const pickedCount = st.selectedIndices.size;
  const ready = pickedCount === st.needCount;

  if (progEl) {
    progEl.textContent = t(`選択中：${pickedCount} / ${st.needCount}体`, `Selected: ${pickedCount} / ${st.needCount}`);
    progEl.classList.toggle('is-ready', ready);
  }
  if (confirmBtn) confirmBtn.disabled = !ready;
  if (confirmLbl) {
    confirmLbl.textContent = st.incomingFighters.length === 1
      ? t('入れ替えて保存', 'Replace & Save')
      : t(`${st.needCount}体を入替保存`, `Replace ${st.needCount}`);
  }
  if (!grid) return;
  grid.innerHTML = '';
  deck.forEach((f, idx) => {
    const selected = st.selectedIndices.has(idx);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `deck-replace-slot${selected ? ' is-selected' : ''}`;
    btn.dataset.idx = String(idx);
    const img = document.createElement('img');
    img.alt = f.title;
    img.draggable = false;
    applyFighterPreview(f, img);
    const sm = document.createElement('small');
    sm.textContent = f.title;
    btn.appendChild(img);
    btn.appendChild(sm);
    if (selected) {
      const badge = document.createElement('span');
      badge.className = 'replace-check-badge';
      badge.textContent = t('入替', 'Swap');
      btn.appendChild(badge);
    }
    btn.addEventListener('click', () => {
      if (!deckReplaceState) return;
      if (deckReplaceState.needCount === 1) {
        deckReplaceState.selectedIndices.clear();
        deckReplaceState.selectedIndices.add(idx);
        playSE('cursor', 0.78);
      } else if (deckReplaceState.selectedIndices.has(idx)) {
        deckReplaceState.selectedIndices.delete(idx);
        playSE('cursor', 0.68);
      } else if (deckReplaceState.selectedIndices.size < deckReplaceState.needCount) {
        deckReplaceState.selectedIndices.add(idx);
        playSE('cursor', 0.78);
      } else {
        playSE('buzz', 0.62);
        showShareToast(t(
          `入れ替えるキャラは${deckReplaceState.needCount}体まで選べます（解除してから選び直せます）`,
          `Select up to ${deckReplaceState.needCount} fighter(s) to replace.`
        ));
        return;
      }
      renderDeckReplaceModalUI();
    });
    grid.appendChild(btn);
  });
}

function openDeckReplaceModal({ incomingFighters = [], onResolved = null }) {
  const list = incomingFighters.slice(0, MAX_DECK_SIZE);
  if (!list.length) return;
  const freeSlots = Math.max(0, MAX_DECK_SIZE - deck.length);
  const needCount = Math.max(1, Math.min(deck.length, list.length - freeSlots));
  deckReplaceState = {
    incomingFighters: list,
    needCount,
    freeSlots,
    selectedIndices: new Set(),
    onResolved
  };

  const titleEl = document.getElementById('deck-replace-title');
  const descEl = document.getElementById('deck-replace-desc');
  const imgEl = document.getElementById('deck-replace-incoming-img');
  const fillBtn = document.getElementById('btn-deck-replace-fill-only');

  if (list.length === 1) {
    const f = list[0];
    if (titleEl) titleEl.textContent = t('入れ替えるキャラを選ぼう（最大16体）', 'Choose Fighter to Replace (Max 16)');
    if (descEl) descEl.textContent = t(
      `デッキがいっぱいです。新キャラ「${f.title}」と入れ替えるキャラを1体選んでください。`,
      `Deck is full. Pick 1 fighter to replace with "${f.title}".`
    );
    if (imgEl) {
      imgEl.classList.remove('hidden');
      applyFighterPreview(f, imgEl);
    }
    if (fillBtn) fillBtn.classList.add('hidden');
  } else {
    if (titleEl) titleEl.textContent = t('パック読込：入れ替えるキャラを選ぼう', 'Pack Import: Choose Fighters to Replace');
    if (descEl) {
      descEl.textContent = freeSlots > 0
        ? t(
          `パック${list.length}体を追加すると${needCount}体オーバーします。入れ替える既存キャラを${needCount}体選んでください（残り${freeSlots}体は空き枠へ追加）。`,
          `Importing ${list.length} fighters exceeds deck limit by ${needCount}. Pick ${needCount} to replace (${freeSlots} go into free slots).`
        )
        : t(
          `デッキが16体満杯です。パック${list.length}体と入れ替える既存キャラを${needCount}体選んでください。`,
          `Deck is full (16). Pick ${needCount} fighter(s) to replace with the ${list.length} imported fighters.`
        );
    }
    if (imgEl) {
      imgEl.classList.remove('hidden');
      applyFighterPreview(list[0], imgEl);
    }
    if (fillBtn) {
      fillBtn.classList.toggle('hidden', freeSlots <= 0);
      fillBtn.textContent = t(
        `既存キャラを残して空き枠の${freeSlots}体だけ追加する`,
        `Keep existing & add ${freeSlots} to free slots only`
      );
    }
  }

  renderDeckReplaceModalUI();
  document.getElementById('deck-replace-modal')?.classList.remove('hidden');
}

document.getElementById('btn-close-deck-replace')?.addEventListener('click', closeDeckReplaceModal);
document.getElementById('btn-deck-replace-cancel')?.addEventListener('click', closeDeckReplaceModal);
document.getElementById('deck-replace-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'deck-replace-modal') closeDeckReplaceModal();
});
document.getElementById('btn-deck-replace-fill-only')?.addEventListener('click', async () => {
  const st = deckReplaceState;
  if (!st || st.freeSlots <= 0) return;
  const toAdd = st.incomingFighters.slice(0, st.freeSlots);
  const cb = st.onResolved;
  closeDeckReplaceModal();
  for (let i = toAdd.length - 1; i >= 0; i--) {
    deck.unshift(toAdd[i]);
  }
  p1Idx = 0;
  detailIdx = 0;
  await saveDeck(deck);
  playSE('confirm_big', 0.88);
  if (cb) cb({ mode: 'fill-only', addedCount: toAdd.length, replacedNames: [], firstIdx: 0 });
});
document.getElementById('btn-deck-replace-confirm')?.addEventListener('click', async () => {
  const st = deckReplaceState;
  if (!st || st.selectedIndices.size !== st.needCount) return;
  const picked = Array.from(st.selectedIndices).sort((a, b) => a - b);
  const incoming = st.incomingFighters;
  const freeSlots = st.freeSlots;
  const cb = st.onResolved;
  closeDeckReplaceModal();

  const replacedNames = [];
  // 1) 選択された既存スロットを新キャラで上書き
  picked.forEach((slotIdx, i) => {
    const oldF = deck[slotIdx];
    if (oldF) {
      replacedNames.push(oldF.title);
      deckSavedSnapshots.delete(oldF.id);
      deckDirtyIds.delete(oldF.id);
    }
    deck[slotIdx] = incoming[i];
  });
  // 2) パック複数読込で空き枠がある場合は残りの新キャラを先頭へ追加
  const extraCount = Math.min(freeSlots, Math.max(0, incoming.length - picked.length));
  for (let j = picked.length + extraCount - 1; j >= picked.length; j--) {
    deck.unshift(incoming[j]);
  }
  const firstIdx = extraCount > 0 ? 0 : picked[0];
  detailIdx = firstIdx;
  p1Idx = firstIdx;
  showingHurtPreview = false;
  await saveDeck(deck);
  playSE('confirm_big', 0.88);
  if (cb) cb({ mode: 'replace', addedCount: picked.length + extraCount, replacedNames, firstIdx });
});

function renderFullDeckScreen() {
  document.getElementById('btn-deck-return-game')?.classList.toggle('hidden', returnScreenFromDeck !== 'screen-game-prep');
  if (detailIdx >= deck.length) detailIdx = 0;
  const grid = document.getElementById('full-deck-grid');
  grid.innerHTML = '';
  deck.forEach((f, idx) => {
    const card = document.createElement('button');
    card.className = `full-deck-card ${idx === detailIdx ? 'active' : ''}`;
    const thumb = document.createElement('img');
    thumb.alt = f.title;
    thumb.draggable = false;
    applyFighterPreview(f, thumb);
    const sm = document.createElement('small');
    sm.textContent = f.title;
    card.appendChild(thumb);
    card.appendChild(sm);
    card.addEventListener('click', () => {
      if (idx === detailIdx) return;
      guardUnsavedDeckNavigation(() => {
        detailIdx = idx;
        p1Idx = idx;
        showingHurtPreview = false;
        playSE('cursor', 0.78);
        renderFullDeckScreen();
      });
    });
    grid.appendChild(card);
  });

  const target = deck[detailIdx];
  const detailImg = document.getElementById('detail-fighter-img');
  if (!target) {
    const titleEl = document.getElementById('detail-fighter-title');
    if (titleEl) titleEl.textContent = t('読み込み中...', 'Loading...');
    if (detailImg) detailImg.classList.add('is-loading-preview');
    syncDeckDirtyUI();
    return;
  }
  ensureDeckBaseline(target);
  if (target) {
    document.getElementById('detail-fighter-title').textContent = target.title;
    document.getElementById('detail-rename-input').value = target.title;
    const reasonEl = document.getElementById('detail-pose-reason');
    if (reasonEl) {
      if (isEn()) {
        const spProf = getFighterSpProfile(target);
        const EN_TYPE = { power: 'POWER', weight: 'WEIGHT', speed: 'SPEED', spin: 'ROLL' };
        reasonEl.textContent = `Auto-calculated from pose silhouette (${EN_TYPE[spProf.id] || 'BALANCED'} specialty)`;
      } else {
        reasonEl.textContent = (target.poseReason || 'ポーズ骨格から自動計算（バランス型）').replace(/SPIN/g, 'ROLL');
      }
    }
    applyFighterPreview(target, detailImg, showingHurtPreview);

    document.getElementById('d-bar-weight').style.width = `${target.stats.weight}%`;
    document.getElementById('d-bar-power').style.width = `${target.stats.power}%`;
    document.getElementById('d-bar-speed').style.width = `${target.stats.speed}%`;
    document.getElementById('d-bar-spin').style.width = `${target.stats.spin}%`;
    document.getElementById('d-val-weight').textContent = target.stats.weight;
    document.getElementById('d-val-power').textContent = target.stats.power;
    document.getElementById('d-val-speed').textContent = target.stats.speed;
    document.getElementById('d-val-spin').textContent = target.stats.spin;
    const spCard = document.getElementById('detail-sp-type-card');
    if (spCard) {
      const spProf = getFighterSpProfile(target);
      const TYPE_NAME_MAP = { power: 'POWER', weight: 'WEIGHT', speed: 'SPEED', spin: 'ROLL' };
      spCard.style.setProperty('--sp-accent', spProf.color);
      const typeNameEl = document.getElementById('detail-type-name');
      if (typeNameEl) typeNameEl.textContent = TYPE_NAME_MAP[spProf.id] || 'POWER';
    }

    // GAME 03 カスタム技ポーズ（殴る・蹴る・ガード）サムネイル更新
    ACTION_POSE_KEYS.forEach((actKey) => {
      const thumbEl = document.getElementById(`deck-act-thumb-${actKey}`);
      const emptyEl = document.getElementById(`deck-act-empty-${actKey}`);
      const clearBtn = document.getElementById(`btn-deck-act-clear-${actKey}`);
      const dataUrl = target.actionDataUrls?.[actKey] || '';
      const hasPose = Boolean(dataUrl);
      if (thumbEl) {
        thumbEl.classList.toggle('hidden', !hasPose);
        if (hasPose) thumbEl.src = dataUrl;
        else thumbEl.removeAttribute('src');
      }
      if (emptyEl) emptyEl.classList.toggle('hidden', hasPose);
      if (clearBtn) clearBtn.disabled = !hasPose;
    });

    const tQuips = sanitizeFighterQuips(target.quips, detailIdx);
    target.quips = tQuips;
    document.getElementById('deck-quip-attack').value = tQuips.attack;
    document.getElementById('deck-quip-hit').value = tQuips.hit;
    document.getElementById('deck-quip-fall').value = tQuips.fall;

    const hasHurt = Boolean(target.hurtDataUrl || target.hurtImg || target.hurtCanvas);
    document.getElementById('btn-toggle-hurt-preview').textContent = showingHurtPreview
      ? t('通常に戻す', 'Normal Face')
      : (hasHurt ? t('変顔を見る', 'Funny Face') : t('変顔未登録', 'No Face Set'));
    const hurtEditBtn = document.getElementById('btn-hurt-edit-deck');
    if (hurtEditBtn) hurtEditBtn.disabled = !hasHurt;
    syncDeckDirtyUI();
  }
}

function applyDraftDetailQuips() {
  const target = deck[detailIdx];
  if (!target) return;
  ensureDeckBaseline(target);
  target.quips = sanitizeFighterQuips({
    icon: target.quips?.icon || '💢',
    attack: document.getElementById('deck-quip-attack')?.value ?? '',
    hit: document.getElementById('deck-quip-hit')?.value ?? '',
    fall: document.getElementById('deck-quip-fall')?.value ?? ''
  }, detailIdx);
  markDeckTargetDirty(target);
}

['deck-quip-attack', 'deck-quip-hit', 'deck-quip-fall'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', () => {
    applyDraftDetailQuips();
  });
});

document.getElementById('btn-deck-revert')?.addEventListener('click', () => {
  const target = deck[detailIdx];
  if (!target || !deckDirtyIds.has(target.id)) return;
  playSE('pop', 0.76);
  openDeckConfirmModal({
    title: '変更を元に戻す',
    message: `「${target.title}」の未保存の編集内容をすべて破棄し、保存前の状態へ戻しますか？`,
    okLabel: '元に戻す',
    okTone: 'pink',
    onConfirm: () => {
      const snap = deckSavedSnapshots.get(target.id);
      if (snap) restoreFighterFromSnapshot(target, snap);
      deckDirtyIds.delete(target.id);
      showingHurtPreview = false;
      renderFullDeckScreen();
      playSE('cancel', 0.85);
      showShareToast(`「${target.title}」を編集前の状態に戻しました！`);
    }
  });
});

document.getElementById('btn-deck-save')?.addEventListener('click', () => {
  const target = deck[detailIdx];
  if (!target || !deckDirtyIds.has(target.id)) return;
  playSE('pop', 0.76);
  openDeckConfirmModal({
    title: '変更を保存する',
    message: `「${target.title}」への編集内容を上書き保存しますか？`,
    okLabel: '保存する',
    okTone: 'green',
    onConfirm: async () => {
      target.quips = sanitizeFighterQuips({
        icon: target.quips?.icon || '💢',
        attack: document.getElementById('deck-quip-attack')?.value ?? target.quips?.attack ?? '',
        hit: document.getElementById('deck-quip-hit')?.value ?? target.quips?.hit ?? '',
        fall: document.getElementById('deck-quip-fall')?.value ?? target.quips?.fall ?? ''
      }, detailIdx);
      deckSavedSnapshots.set(target.id, snapshotFighterForDeck(target));
      deckDirtyIds.delete(target.id);
      syncDeckDirtyUI();
      playSE('confirm_big', 0.88);
      showShareToast(`「${target.title}」の変更を保存しました！`);
      try {
        await saveDeck(deck);
        if (p2p.isOnline() && detailIdx === p1Idx) p2p.sendFighter(getP1Fighter(), userNames.p1);
      } catch (err) {
        console.warn('[DeckSave]', err);
      }
    }
  });
});

document.getElementById('btn-deck-back').addEventListener('click', () => {
  guardUnsavedDeckNavigation(() => {
    returnScreenFromDeck = 'screen-lobby';
    updateLobbyCounts();
    showScreen('screen-lobby');
  });
});
document.getElementById('btn-deck-return-game')?.addEventListener('click', () => {
  guardUnsavedDeckNavigation(() => {
    returnScreenFromDeck = 'screen-lobby';
    updateLobbyCounts();
    renderGamePrepScreen();
    showScreen('screen-game-prep');
  });
});
document.getElementById('btn-deck-add-photo')?.addEventListener('click', () => {
  guardUnsavedDeckNavigation(() => {
    returnScreenFromCutout = 'screen-deck';
    openCutoutEditor();
  });
});
document.getElementById('btn-toggle-hurt-preview').addEventListener('click', () => {
  const target = deck[detailIdx];
  if (!target?.hurtDataUrl && !target?.hurtImg && !target?.hurtCanvas) return;
  showingHurtPreview = !showingHurtPreview;
  renderFullDeckScreen();
});
async function applyDeckHurtFaceFile(file) {
  const target = deck[detailIdx];
  if (!file || !target) return;
  try {
    showShareToast('変顔から顔だけを自動抽出しています...');
    const { faceCanvas, faceOrigCanvas } = await extractHurtFaceFromFile(file, 256);
    if (faceOrigCanvas) { faceOrigCanvas.width = 0; faceOrigCanvas.height = 0; }
    const bodySrc = getFighterCleanDrawable(target) || getFighterDrawable(target, false);
    if (!bodySrc) throw new Error('Body source missing');
    // 元の全身ボディをWORK_SIZEへ描画して顔位置をAI自動検出
    const bodyWork = document.createElement('canvas');
    bodyWork.width = WORK_SIZE;
    bodyWork.height = WORK_SIZE;
    const bctx = bodyWork.getContext('2d');
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(bodySrc, 0, 0, WORK_SIZE, WORK_SIZE);
    const bodyFaceDet = await detectFaceRegionSmart(bodyWork, bodyWork);
    if (bodyFaceDet && typeof bodyFaceDet.x === 'number') {
      target.faceBox = {
        x: Math.round((bodyFaceDet.x / WORK_SIZE) * 1000) / 1000,
        y: Math.round((bodyFaceDet.y / WORK_SIZE) * 1000) / 1000,
        r: Math.round(((bodyFaceDet.r || 78) / WORK_SIZE) * 1000) / 1000,
        normalized: true
      };
    }
    const composed = composeBodyWithHurtFace(bodyWork, faceCanvas, bodyFaceDet);
    bodyWork.width = 0; bodyWork.height = 0;
    faceCanvas.width = 0; faceCanvas.height = 0;

    let finalHurtCanvas = composed;
    if (target.censorMeta && target.censorMeta.mode && target.censorMeta.mode !== 'none') {
      // 顔モザイク保護維持：モザイク焼き込み済みキャラへ後から変顔変更した場合も自動で再焼き込み！
      finalHurtCanvas = bakeFaceCensorToNewCanvas(composed, {
        ...target.censorMeta,
        x: bodyFaceDet.x,
        y: bodyFaceDet.y,
        r: bodyFaceDet.r
      });
      composed.width = 0; composed.height = 0;
    }

    // 元の白フチ設定のまま顔だけ変顔ステッカーを生成して上書き保存
    const tempBuilt = buildStickerAndStats(finalHurtCanvas, {
      borderOpts: target.borderOpts || DEFAULT_BORDER_OPTS,
      censorMeta: target.censorMeta || null
    });
    finalHurtCanvas.width = 0; finalHurtCanvas.height = 0;
    ensureDeckBaseline(target);
    target.hurtDataUrl = tempBuilt.dataUrl;
    target.hurtImg = tempBuilt.img;
    target.hurtCanvas = tempBuilt.canvas;
    target.cleanHurtDataUrl = tempBuilt.cleanDataUrl;
    target.cleanHurtImg = tempBuilt.cleanImg;
    target.cleanHurtCanvas = tempBuilt.cleanCanvas;

    showingHurtPreview = true;
    markDeckTargetDirty(target);
    renderFullDeckScreen();
    playSE('confirm', 0.85);
    showShareToast(`「${target.title}」の変顔を反映しました！（下の「変更を保存」で確定）`);
  } catch (_) {
    playSE('buzz', 0.85);
    showShareToast('変顔の読み込みに失敗しました。顔がはっきり写った写真でお試しください！');
  }
}

document.getElementById('deck-hurt-face-input')?.addEventListener('change', (e) => {
  const inputEl = e.target;
  const file = inputEl.files?.[0];
  inputEl.value = '';
  if (!file) return;
  closeDeckCustomizeModal();
  openHurtChoiceModal(file, 'deck');
});
document.getElementById('btn-hurt-edit-deck')?.addEventListener('click', () => {
  closeDeckCustomizeModal();
  openDeckHurtFaceInPhotoEditor(detailIdx);
});
document.getElementById('btn-hurt-clear-deck')?.addEventListener('click', () => {
  const target = deck[detailIdx];
  if (!target) return;
  const hasHurt = Boolean(target.hurtDataUrl || target.hurtImg || target.hurtCanvas);
  if (!hasHurt) return;
  ensureDeckBaseline(target);
  target.hurtDataUrl = null;
  target.hurtImg = null;
  target.hurtCanvas = null;
  target.cleanHurtDataUrl = null;
  target.cleanHurtImg = null;
  target.cleanHurtCanvas = null;
  showingHurtPreview = false;
  markDeckTargetDirty(target);
  closeDeckCustomizeModal();
  renderFullDeckScreen();
  showShareToast(`「${target.title}」の変顔を解除しました（下の「変更を保存」で確定）`);
});

// デッキ：名前変更ポップアップ（最大12文字表記＆リアルタイムカウンター付き・ドラフト反映）
function syncDeckRenameCounter() {
  const inp = document.getElementById('detail-rename-input');
  const cnt = document.getElementById('deck-rename-count');
  if (cnt && inp) {
    cnt.textContent = `${inp.value.length} / 12文字`;
  }
}
function openDeckRenameModal() {
  const target = deck[detailIdx];
  if (!target) return;
  const modal = document.getElementById('deck-rename-modal');
  const inp = document.getElementById('detail-rename-input');
  if (inp) inp.value = target.title || '';
  syncDeckRenameCounter();
  modal?.classList.remove('hidden');
  setTimeout(() => {
    if (inp) { inp.focus(); inp.select(); }
  }, 40);
}
function closeDeckRenameModal() {
  document.getElementById('deck-rename-modal')?.classList.add('hidden');
}
function confirmDeckRename() {
  const target = deck[detailIdx];
  const val = document.getElementById('detail-rename-input')?.value?.trim();
  if (!target || !val) {
    playSE('buzz', 0.72);
    showShareToast('キャラ名を入力してください！');
    return;
  }
  const changed = target.title !== val;
  if (changed) {
    ensureDeckBaseline(target);
    target.title = val;
    markDeckTargetDirty(target);
  }
  closeDeckRenameModal();
  renderFullDeckScreen();
  playSE('confirm', 0.8);
  showShareToast(changed
    ? `キャラ名を「${val}」に変更しました！（下の「変更を保存」で確定）`
    : `キャラ名は「${val}」のままです`);
}
document.getElementById('btn-open-rename-modal')?.addEventListener('click', () => {
  openDeckRenameModal();
});
document.getElementById('btn-close-rename-modal')?.addEventListener('click', closeDeckRenameModal);
document.getElementById('btn-cancel-rename-modal')?.addEventListener('click', closeDeckRenameModal);
document.getElementById('deck-rename-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'deck-rename-modal') closeDeckRenameModal();
});
document.getElementById('btn-detail-rename')?.addEventListener('click', confirmDeckRename);
document.getElementById('detail-rename-input')?.addEventListener('input', syncDeckRenameCounter);
document.getElementById('detail-rename-input')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    confirmDeckRename();
  }
});

// デッキ：「キャラをカスタマイズ」統合モーダル（全身を編集／変顔を編集／技ポーズを編集）
function openDeckCustomizeModal() {
  const target = deck[detailIdx];
  if (!target) return;
  const titleEl = document.getElementById('deck-customize-modal-title');
  if (titleEl) titleEl.textContent = t(`「${target.title}」をカスタマイズ`, `Customize "${target.title}"`);
  const hasHurt = Boolean(target.hurtDataUrl || target.hurtImg || target.hurtCanvas);
  const hurtEditBtn = document.getElementById('btn-hurt-edit-deck');
  if (hurtEditBtn) hurtEditBtn.disabled = !hasHurt;
  const hurtClearBtn = document.getElementById('btn-hurt-clear-deck');
  if (hurtClearBtn) hurtClearBtn.disabled = !hasHurt;
  ACTION_POSE_KEYS.forEach((actKey) => {
    const clearBtn = document.getElementById(`btn-deck-act-clear-${actKey}`);
    if (clearBtn) clearBtn.disabled = !target.actionDataUrls?.[actKey];
  });
  document.getElementById('deck-customize-modal')?.classList.remove('hidden');
}
function closeDeckCustomizeModal() {
  document.getElementById('deck-customize-modal')?.classList.add('hidden');
}
document.getElementById('btn-open-deck-customize')?.addEventListener('click', () => {
  openDeckCustomizeModal();
});
document.getElementById('btn-close-deck-customize')?.addEventListener('click', closeDeckCustomizeModal);
document.getElementById('deck-customize-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'deck-customize-modal') closeDeckCustomizeModal();
});
document.getElementById('btn-cust-body-edit')?.addEventListener('click', () => {
  closeDeckCustomizeModal();
  openDeckBodyInPhotoEditor(detailIdx);
});
document.getElementById('btn-cust-body-recam')?.addEventListener('click', () => {
  closeDeckCustomizeModal();
  openLiveCameraModal('body-deck');
});
document.getElementById('deck-body-photo-input')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  closeDeckCustomizeModal();
  await applyDeckBodyPhotoFile(file);
});

async function applyDeckBodyPhotoFile(file) {
  const target = deck[detailIdx];
  if (!file || !target) return;
  try {
    showShareToast('端末内AIで画像の安全性を確認中...');
    const safety = await verifyUserPhotoSafety(file);
    if (!safety.ok) return;
    showShareToast('全身写真をAI切り抜きしています...');
    const res = await autoCutoutHuman(file);
    const check = validateCutoutHasSubject(res.cutCanvas, res.engine);
    if (!check.ok) {
      if (res.originalCanvas) { res.originalCanvas.width = 0; res.originalCanvas.height = 0; }
      if (res.cutCanvas) { res.cutCanvas.width = 0; res.cutCanvas.height = 0; }
      playSE('buzz', 0.85);
      showShareToast(check.message || '人物を検出できませんでした。別の写真でお試しください！');
      return;
    }
    let bodySrc = res.cutCanvas;
    let bodyFaceDet = null;
    try { bodyFaceDet = await detectFaceRegionSmart(res.originalCanvas, res.cutCanvas); } catch (_) {}
    if (target.censorMeta && target.censorMeta.mode && target.censorMeta.mode !== 'none' && bodyFaceDet) {
      bodySrc = bakeFaceCensorToNewCanvas(res.cutCanvas, {
        ...target.censorMeta,
        x: bodyFaceDet.x,
        y: bodyFaceDet.y,
        r: bodyFaceDet.r
      });
    }
    const built = buildStickerAndStats(bodySrc, {
      id: target.id,
      customTitle: target.title,
      allowShare: target.allowShare !== false,
      borderOpts: target.borderOpts || DEFAULT_BORDER_OPTS,
      quips: target.quips,
      faceBox: bodyFaceDet || target.faceBox || null,
      censorMeta: target.censorMeta || null
    });
    if (bodySrc !== res.cutCanvas) { bodySrc.width = 0; bodySrc.height = 0; }
    if (res.originalCanvas) { res.originalCanvas.width = 0; res.originalCanvas.height = 0; }
    if (res.cutCanvas) { res.cutCanvas.width = 0; res.cutCanvas.height = 0; }

    ensureDeckBaseline(target);
    target.dataUrl = built.dataUrl;
    target.img = built.img;
    target.canvas = built.canvas;
    target.cleanDataUrl = built.cleanDataUrl;
    target.cleanImg = built.cleanImg;
    target.cleanCanvas = built.cleanCanvas;
    target.stats = built.stats;
    target.hull = built.hull;
    target.poseReason = built.poseReason;
    target.faceBox = built.faceBox;
    showingHurtPreview = false;
    markDeckTargetDirty(target);
    renderFullDeckScreen();
    playSE('confirm', 0.85);
    showShareToast(`「${target.title}」の全身写真を反映しました！（下の「変更を保存」で確定）`);
  } catch (err) {
    console.warn('[ApplyDeckBodyPhoto]', err);
    playSE('buzz', 0.85);
    showShareToast('全身写真の読み込みに失敗しました。別の写真でお試しください！');
  }
}

// GAME 03 カスタム技ポーズ6枠（弱攻撃・強攻撃・ガード・弱タメ・強タメ・SP必殺）写真登録・詳細編集・解除
const ACTION_POSE_LABELS = {
  punch: '弱攻撃',
  kick: '強攻撃',
  guard: 'ガード',
  upper: '弱タメ',
  throw: '強タメ',
  sp: 'SP必殺'
};
let actionPoseEditContext = null; // null | { fighterIdx, actKey }
let hurtFaceEditContext = null;   // null | { mode: 'cutout'|'cutout-manual'|'deck'|'deck-manual'|'deck-body', isFaceOnly?, fighterIdx?, bodyBackup? }

function cloneCanvasToWork(srcCanvas) {
  if (!srcCanvas) return null;
  const c = document.createElement('canvas');
  c.width = WORK_SIZE;
  c.height = WORK_SIZE;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, WORK_SIZE, WORK_SIZE);
  return c;
}

// 手動編集スタジオで残した不透明ピクセルを中央フィットした 256x256 頭部パーツへ変換
function packManualEditedCanvasToHeadPart(srcCanvas, outSize = 256) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const d = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (d[(y * w + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (maxX > minX + 4 && maxY > minY + 4) {
    const bw = maxX - minX + 2;
    const bh = maxY - minY + 2;
    const sc = Math.min((outSize * 0.86) / bw, (outSize * 0.86) / bh);
    const dw = bw * sc;
    const dh = bh * sc;
    ctx.drawImage(srcCanvas, minX, minY, bw, bh, (outSize - dw) * 0.5, (outSize - dh) * 0.5, dw, dh);
  } else {
    ctx.drawImage(srcCanvas, 0, 0, outSize, outSize);
  }
  out._cropHalfRatio = 1.65;
  out._hasFullHead = true;
  return out;
}

async function openManualHurtPhotoInEditor(file, targetMode = 'cutout') {
  try {
    const rawWork = await loadPhotoToHighResCanvas(file);
    let bodyBackup = null;
    if (targetMode === 'cutout') {
      bodyBackup = {
        cut: cloneCanvasToWork(cutoutCanvas),
        orig: cloneCanvasToWork(originalPhotoCanvas),
        initCut: cloneCanvasToWork(initialAICutCanvas),
        masterCut: cloneCanvasToWork(masterInitialCutCanvas),
        masterOrig: cloneCanvasToWork(masterInitialOrigCanvas),
        maskObj: currentMaskObj,
        censor: { ...faceCensorState }
      };
    }
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(rawWork, 0, 0);
    originalPhotoCanvas = rawWork;
    initialAICutCanvas = cloneCanvasToWork(rawWork);
    masterInitialCutCanvas = cloneCanvasToWork(rawWork);
    masterInitialOrigCanvas = cloneCanvasToWork(rawWork);
    currentMaskObj = null;
    faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: WORK_SIZE / 2, r: 160, blockSize: 24, angleDeg: 0, autoDetected: false };
    hurtFaceEditContext = targetMode === 'deck'
      ? { mode: 'deck-manual', fighterIdx: detailIdx }
      : { mode: 'cutout-manual', isFaceOnly: true, bodyBackup };
    openPhotoEditorStudio('cut', '変顔を手動編集中！消しゴム・AI切抜・サイズ回転で顔（髪込み）だけ残して「編集完了」を押そう');
  } catch (err) {
    console.warn('[OpenManualHurtEditor]', err);
    playSE('buzz', 0.85);
    showShareToast('変顔写真の読み込みに失敗しました。別の写真でお試しください！');
  }
}

async function openDeckBodyInPhotoEditor(fighterIdx) {
  const target = deck[fighterIdx];
  if (!target) return;
  const bodyDrawable = getFighterCleanDrawable(target) || getFighterDrawable(target, false);
  if (!bodyDrawable) {
    showShareToast('キャラ画像が見つかりませんでした。');
    return;
  }
  const baseCv = cloneCanvasToWork(bodyDrawable);
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(baseCv, 0, 0);
  originalPhotoCanvas = baseCv;
  initialAICutCanvas = cloneCanvasToWork(baseCv);
  masterInitialCutCanvas = cloneCanvasToWork(baseCv);
  masterInitialOrigCanvas = cloneCanvasToWork(baseCv);
  currentMaskObj = null;
  faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: Math.round(WORK_SIZE * 0.25), r: 96, blockSize: 24, angleDeg: 0, autoDetected: false };
  hurtFaceEditContext = { mode: 'deck-body', fighterIdx };
  openPhotoEditorStudio('cut', `「${target.title}」の全身を詳細編集中！切り抜き修正・顔隠し・サイズ回転ができます`);
}

async function openDeckHurtFaceInPhotoEditor(fighterIdx) {
  const target = deck[fighterIdx];
  if (!target) return;
  const hurtDrawable =
    (target.cleanHurtImg && target.cleanHurtImg.complete && target.cleanHurtImg.naturalWidth > 0)
      ? target.cleanHurtImg
      : (target.cleanHurtCanvas || ((target.hurtImg && target.hurtImg.complete && target.hurtImg.naturalWidth > 0) ? target.hurtImg : target.hurtCanvas));
  const srcUrl = target.cleanHurtDataUrl || target.hurtDataUrl;
  if (!hurtDrawable && !srcUrl) {
    showShareToast('先に「変顔を撮影」または「変顔写真」から変顔を登録してください！');
    return;
  }
  try {
    const loaded = hurtDrawable || await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = srcUrl;
    });
    const baseCv = cloneCanvasToWork(loaded);
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(baseCv, 0, 0);
    originalPhotoCanvas = baseCv;
    initialAICutCanvas = cloneCanvasToWork(baseCv);
    masterInitialCutCanvas = cloneCanvasToWork(baseCv);
    masterInitialOrigCanvas = cloneCanvasToWork(baseCv);
    currentMaskObj = null;
    faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: Math.round(WORK_SIZE * 0.25), r: 96, blockSize: 24, angleDeg: 0, autoDetected: false };
    hurtFaceEditContext = { mode: 'deck', fighterIdx };
    openPhotoEditorStudio('cut', `「${target.title}」の変顔を詳細編集中！拡大して髪・輪郭やサイズを仕上げられます`);
  } catch (err) {
    console.warn('[OpenDeckHurtEditor]', err);
    showShareToast('変顔の詳細編集の起動に失敗しました。');
  }
}

function openCutoutHurtFaceInPhotoEditor() {
  const srcHurt = hurtFaceOnlySource || hurtCutoutSource;
  if (!srcHurt) {
    showShareToast('先に「変顔を撮影」または「変顔写真」から変顔を登録してください！');
    return;
  }
  const bodyBackup = {
    cut: cloneCanvasToWork(cutoutCanvas),
    orig: cloneCanvasToWork(originalPhotoCanvas),
    initCut: cloneCanvasToWork(initialAICutCanvas),
    masterCut: cloneCanvasToWork(masterInitialCutCanvas),
    masterOrig: cloneCanvasToWork(masterInitialOrigCanvas),
    maskObj: currentMaskObj,
    censor: { ...faceCensorState }
  };

  const hurtWork = cloneCanvasToWork(srcHurt);
  const hurtOrig = hurtFaceOrigSource ? cloneCanvasToWork(hurtFaceOrigSource) : cloneCanvasToWork(srcHurt);
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(hurtWork, 0, 0);
  originalPhotoCanvas = hurtOrig;
  initialAICutCanvas = cloneCanvasToWork(hurtWork);
  masterInitialCutCanvas = cloneCanvasToWork(hurtWork);
  masterInitialOrigCanvas = cloneCanvasToWork(hurtOrig);
  currentMaskObj = null;
  faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: WORK_SIZE / 2, r: 160, blockSize: 24, angleDeg: 0, autoDetected: false };
  hurtWork.width = 0;
  hurtWork.height = 0;

  hurtFaceEditContext = {
    mode: 'cutout',
    isFaceOnly: Boolean(hurtFaceOnlySource),
    bodyBackup
  };
  openPhotoEditorStudio('cut', '変顔を詳細編集中！消しゴム・復元ブラシ・サイズ回転で仕上げられます');
}

async function openActionPoseInPhotoEditor(fighterIdx, actKey) {
  const target = deck[fighterIdx];
  if (!target) return;
  const srcUrl = target.actionDataUrls?.[actKey] || target.cleanDataUrl || target.dataUrl;
  if (!srcUrl) {
    showShareToast('先に「写真登録」から画像を取り込んでください！');
    return;
  }
  try {
    const loaded = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = srcUrl;
    });
    const baseCv = document.createElement('canvas');
    baseCv.width = WORK_SIZE;
    baseCv.height = WORK_SIZE;
    const bctx = baseCv.getContext('2d');
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    const sw = loaded.naturalWidth || loaded.width || WORK_SIZE;
    const sh = loaded.naturalHeight || loaded.height || WORK_SIZE;
    const sc = Math.min((WORK_SIZE * 0.92) / sw, (WORK_SIZE * 0.92) / sh);
    const dw = sw * sc;
    const dh = sh * sc;
    bctx.drawImage(loaded, (WORK_SIZE - dw) * 0.5, (WORK_SIZE - dh) * 0.5, dw, dh);

    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(baseCv, 0, 0);
    originalPhotoCanvas = baseCv;
    initialAICutCanvas = cloneCanvasToWork(baseCv);
    masterInitialCutCanvas = cloneCanvasToWork(baseCv);
    masterInitialOrigCanvas = cloneCanvasToWork(baseCv);
    currentMaskObj = null;
    faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: Math.round(WORK_SIZE * 0.25), r: 96, blockSize: 24, angleDeg: 0, autoDetected: false };
    actionPoseEditContext = { fighterIdx, actKey };
    openPhotoEditorStudio('cut');
  } catch (err) {
    console.warn('[OpenActionPoseEditor]', err);
    showShareToast('詳細編集の起動に失敗しました。');
  }
}

async function applyDeckActionPoseFile(actKey, file) {
  const target = deck[detailIdx];
  if (!file || !target) return;
  const label = ACTION_POSE_LABELS[actKey] || actKey;
  showShareToast(`「${label}」ポーズの安全性を確認中…`);
  const safety = await verifyUserPhotoSafety(file);
  if (!safety.ok) return;
  showShareToast(`「${label}」ポーズをAI切り抜き中…`);
  try {
    const res = await autoCutoutHuman(file);
    const check = validateCutoutHasSubject(res.cutCanvas, res.engine);
    if (!check.ok) {
      if (res.originalCanvas) { res.originalCanvas.width = 0; res.originalCanvas.height = 0; }
      if (res.cutCanvas) { res.cutCanvas.width = 0; res.cutCanvas.height = 0; }
      showShareToast(check.message || '人物・被写体を検出できませんでした。別の写真でお試しください！');
      return;
    }
    const sticker = await buildActionPoseSticker(res.cutCanvas, currentEditorBorderOpts());
    if (res.originalCanvas) { res.originalCanvas.width = 0; res.originalCanvas.height = 0; }
    if (res.cutCanvas) { res.cutCanvas.width = 0; res.cutCanvas.height = 0; }
    ensureDeckBaseline(target);
    if (!target.actionDataUrls) target.actionDataUrls = {};
    if (!target.actionImgs) target.actionImgs = {};
    target.actionDataUrls[actKey] = sticker.dataUrl;
    target.actionImgs[actKey] = sticker.img;
    markDeckTargetDirty(target);
    renderFullDeckScreen();
    playSE('confirm', 0.8);
    showShareToast(`【${label}】技ポーズを反映しました！（下の「変更を保存」で確定）`);
  } catch (err) {
    console.warn('[ActionPoseUpload]', err);
    showShareToast('技ポーズの切り抜きに失敗しました。別の写真でお試しください。');
  }
}

ACTION_POSE_KEYS.forEach((actKey) => {
  const fileEl = document.getElementById(`deck-act-file-${actKey}`);
  const editBtn = document.getElementById(`btn-deck-act-edit-${actKey}`);
  const camBtn = document.getElementById(`btn-deck-act-cam-${actKey}`);
  const clearBtn = document.getElementById(`btn-deck-act-clear-${actKey}`);

  editBtn?.addEventListener('click', () => {
    closeDeckCustomizeModal();
    openActionPoseInPhotoEditor(detailIdx, actKey);
  });

  camBtn?.addEventListener('click', () => {
    closeDeckCustomizeModal();
    openLiveCameraModal(`act-deck:${actKey}`);
  });

  fileEl?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    closeDeckCustomizeModal();
    await applyDeckActionPoseFile(actKey, file);
  });

  clearBtn?.addEventListener('click', () => {
    const target = deck[detailIdx];
    if (!target || !target.actionDataUrls?.[actKey]) return;
    ensureDeckBaseline(target);
    delete target.actionDataUrls[actKey];
    if (target.actionImgs) delete target.actionImgs[actKey];
    markDeckTargetDirty(target);
    renderFullDeckScreen();
    clearBtn.disabled = true;
    showShareToast(`【${ACTION_POSE_LABELS[actKey]}】技ポーズを解除しました（下の「変更を保存」で確定）`);
  });
});
document.getElementById('btn-detail-delete').addEventListener('click', () => {
  if (deck.length <= 1) {
    playSE('buzz', 0.72);
    showShareToast('デッキには最低1体のキャラが必要です！');
    return;
  }
  const target = deck[detailIdx];
  if (!target) return;
  playSE('pop', 0.76);
  openDeckConfirmModal({
    title: 'キャラを削除する',
    message: `「${target.title}」をマイキャラデッキから完全に削除しますか？\n（この操作は元に戻せません）`,
    okLabel: '削除する',
    okTone: 'pink',
    onConfirm: async () => {
      deckSavedSnapshots.delete(target.id);
      deckDirtyIds.delete(target.id);
      deck.splice(detailIdx, 1);
      detailIdx = 0;
      p1Idx = 0;
      p2Idx = Math.min(1, deck.length - 1);
      showingHurtPreview = false;
      renderFullDeckScreen();
      playSE('cancel', 0.86);
      showShareToast(`「${target.title}」をデッキから削除しました`);
      try {
        await saveDeck(deck);
      } catch (err) {
        console.warn('[DeleteFighter]', err);
      }
    }
  });
});

document.getElementById('btn-export-deck').addEventListener('click', () => {
  trackAnalyticsEvent('streamer_pack_action', { action: 'export', count: deck.length, lang: getLang() });
  exportDeckAsPack(deck);
});
document.getElementById('pack-import-input').addEventListener('change', async (e) => {
  const inputEl = e.target;
  const file = inputEl.files?.[0];
  inputEl.value = '';
  if (!file) return;
  try {
    const incomingRaw = await parsePackFileToFighters(file);
    if (!incomingRaw.length) {
      playSE('buzz', 0.72);
      showShareToast('パック内に読み込めるキャラが見つかりませんでした。');
      return;
    }
    const incoming = [];
    let blockedCount = 0;
    for (const f of incomingRaw) {
      const checkSrc = f.cleanDataUrl || f.dataUrl;
      const safety = checkSrc ? await verifyUserPhotoSafety(checkSrc) : { ok: true };
      if (safety.ok) incoming.push(f);
      else blockedCount++;
    }
    if (!incoming.length) {
      playSE('buzz', 0.85);
      showShareToast('パック内の画像が不適切画像チェックでブロックされたため読み込めませんでした。');
      return;
    }
    if (blockedCount > 0) {
      showShareToast(`安全チェックにより${blockedCount}体を除外し、安全な${incoming.length}体を読み込みます`);
    }
    const cappedIncoming = incoming.slice(0, MAX_DECK_SIZE);
    if (deck.length + cappedIncoming.length <= MAX_DECK_SIZE) {
      for (let i = cappedIncoming.length - 1; i >= 0; i--) {
        deck.unshift(cappedIncoming[i]);
      }
      detailIdx = 0;
      p1Idx = 0;
      showingHurtPreview = false;
      await saveDeck(deck);
      renderFullDeckScreen();
      updateLobbyCounts();
      trackAnalyticsEvent('streamer_pack_action', { action: 'import', count: cappedIncoming.length, lang: getLang() });
      playSE('confirm_big', 0.88);
      showShareToast(`配布パックから${cappedIncoming.length}体のキャラをデッキに追加しました！`);
      return;
    }
    openDeckReplaceModal({
      incomingFighters: cappedIncoming,
      onResolved: ({ mode, addedCount, replacedNames }) => {
        renderFullDeckScreen();
        updateLobbyCounts();
        trackAnalyticsEvent('streamer_pack_action', { action: 'import', count: addedCount, lang: getLang() });
        if (mode === 'fill-only') {
          showShareToast(t(`空き枠へ配布パックから${addedCount}体を追加しました！`, `Added ${addedCount} fighter(s) into empty slots!`));
        } else {
          showShareToast(t(`${replacedNames.length}体と入れ替えて計${addedCount}体をデッキへ読み込みました！`, `Replaced ${replacedNames.length} and imported ${addedCount} fighter(s)!`));
        }
      }
    });
  } catch (err) {
    console.warn('[PackImport]', err);
    playSE('buzz', 0.78);
    showShareToast('パックファイルの読み込みに失敗しました。');
  }
});

// =========================================================
// 高画質1024px AI切り抜き ＆ 方針Aライブ白フチ ＆ リアルタイム性能診断
// =========================================================
const borderBackdropCanvas = document.getElementById('cutout-border-canvas');
const cutoutCanvas = document.getElementById('cutout-canvas');
const cutoutCtx = cutoutCanvas.getContext('2d');
const censorCanvas = document.getElementById('cutout-censor-canvas');
const censorCtx = censorCanvas.getContext('2d');
const overlayCanvas = document.getElementById('cutout-overlay-canvas');
const overlayCtx = overlayCanvas.getContext('2d');
const previewSummaryCanvas = document.getElementById('cutout-preview-canvas');
const previewSummaryCtx = previewSummaryCanvas?.getContext('2d') || null;
const zoomStageEl = document.getElementById('cutout-zoom-stage');

let editingFighterId = null; // null = 新規作成 / 既存ID = 再編集モード
let hasCutoutPhoto = false;  // 新規作成でまだ写真を取り込んでいない間はプレビュー・診断・詳細編集を非表示！
let undoStack = [];
let redoStack = [];
let studioEntryBackup = null;

// 取り込んだ本来の写真状態（サイズ・回転の「リセット」で確実にここへ戻す！）
let masterInitialCutCanvas = null;
let masterInitialOrigCanvas = null;

// 拡大縮小＆パン状態（専用スタジオ）
let editorZoom = 1.0;
let editorPanX = 0;
let editorPanY = 0;
let editorPanMode = false;
let spaceKeyPanHeld = false;
let isPanningEditor = false;
let panStartClientX = 0;
let panStartClientY = 0;
let panStartX = 0;
let panStartY = 0;
let pinchStartDist = 0;
let pinchStartZoom = 1.0;
let pinchMidX = 0;
let pinchMidY = 0;
let pinchStartPanX = 0;
let pinchStartPanY = 0;

// 写真本体の拡大・回転・反転状態
let photoTransformState = { scale: 1.0, rotateDeg: 0, flipH: false };
let transformBaseCutCanvas = null;
let transformBaseOrigCanvas = null;

function syncCutoutPhotoVisibility() {
  const stageCol = document.getElementById('cutout-stage-col');
  const layout = document.getElementById('cutout-work-layout');
  const showStage = Boolean(hasCutoutPhoto || editingFighterId);
  stageCol?.classList.toggle('hidden', !showStage);
  layout?.classList.toggle('no-photo-yet', !showStage);
}

function captureMasterInitialSnapshot() {
  masterInitialCutCanvas = document.createElement('canvas');
  masterInitialCutCanvas.width = WORK_SIZE;
  masterInitialCutCanvas.height = WORK_SIZE;
  masterInitialCutCanvas.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  if (originalPhotoCanvas) {
    masterInitialOrigCanvas = document.createElement('canvas');
    masterInitialOrigCanvas.width = WORK_SIZE;
    masterInitialOrigCanvas.height = WORK_SIZE;
    masterInitialOrigCanvas.getContext('2d').drawImage(originalPhotoCanvas, 0, 0);
  } else {
    masterInitialOrigCanvas = null;
  }
}

function clampEditorPan() {
  const vp = document.getElementById('cutout-viewport');
  if (!vp) return;
  // 100%時でもPCマウス・スマホで自由に位置を動かせるよう余裕を持たせる！
  const maxPanX = Math.max(vp.clientWidth * 0.35, (vp.clientWidth * (editorZoom - 1)) * 0.55 + vp.clientWidth * 0.18);
  const maxPanY = Math.max(vp.clientHeight * 0.35, (vp.clientHeight * (editorZoom - 1)) * 0.55 + vp.clientHeight * 0.18);
  editorPanX = Math.max(-maxPanX, Math.min(maxPanX, editorPanX));
  editorPanY = Math.max(-maxPanY, Math.min(maxPanY, editorPanY));
}

function applyEditorZoomTransform() {
  clampEditorPan();
  if (zoomStageEl) {
    zoomStageEl.style.transform = `translate(${editorPanX.toFixed(1)}px, ${editorPanY.toFixed(1)}px) scale(${editorZoom.toFixed(3)})`;
  }
  const pctEl = document.getElementById('btn-editor-zoom-reset');
  if (pctEl) pctEl.textContent = `${Math.round(editorZoom * 100)}%`;
  const panActive = editorPanMode || spaceKeyPanHeld;
  const panBtn = document.getElementById('btn-editor-pan-toggle');
  if (panBtn) panBtn.classList.toggle('active-tool', panActive);
  if (cutoutCanvas) {
    cutoutCanvas.style.cursor = panActive ? (isPanningEditor ? 'grabbing' : 'grab') : 'none';
  }
}

function resetEditorZoomView() {
  editorZoom = 1.0;
  editorPanX = 0;
  editorPanY = 0;
  editorPanMode = false;
  applyEditorZoomTransform();
}

let currentEditorTab = 'cut';
let transformBaseCensor = null;
let faceDetectSeq = 0;

function setPhotoEditorTab(tabKey) {
  currentEditorTab = tabKey || 'cut';
  const col = document.querySelector('.photo-editor-tools-col');
  if (col) col.dataset.editorTab = currentEditorTab;
  cutoutCanvas.classList.toggle('editor-no-brush-cursor', currentEditorTab !== 'cut');
  document.querySelectorAll('.photo-etab').forEach((b) => {
    b.classList.toggle('active', b.dataset.etab === currentEditorTab);
  });
  document.querySelectorAll('.photo-editor-pane').forEach((p) => {
    p.classList.toggle('hidden', p.dataset.editorPane !== currentEditorTab);
  });
  if (currentEditorTab === 'transform') {
    captureTransformBaseSnapshot();
  }
  renderBrushCursorOverlay();
}

function captureTransformBaseSnapshot() {
  transformBaseCutCanvas = document.createElement('canvas');
  transformBaseCutCanvas.width = WORK_SIZE;
  transformBaseCutCanvas.height = WORK_SIZE;
  transformBaseCutCanvas.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  if (originalPhotoCanvas) {
    transformBaseOrigCanvas = document.createElement('canvas');
    transformBaseOrigCanvas.width = WORK_SIZE;
    transformBaseOrigCanvas.height = WORK_SIZE;
    transformBaseOrigCanvas.getContext('2d').drawImage(originalPhotoCanvas, 0, 0);
  } else {
    transformBaseOrigCanvas = null;
  }
  transformBaseCensor = { ...faceCensorState };
  photoTransformState = { scale: 1.0, rotateDeg: 0, flipH: false };
  syncPhotoTransformSliders();
}

function syncPhotoTransformSliders() {
  const scEl = document.getElementById('photo-scale-slider');
  const scVal = document.getElementById('photo-scale-val');
  const rtEl = document.getElementById('photo-rotate-slider');
  const rtVal = document.getElementById('photo-rotate-val');
  const flBtn = document.getElementById('btn-photo-flip-h');
  if (scEl) scEl.value = String(Math.round(photoTransformState.scale * 100));
  if (scVal) scVal.textContent = `${Math.round(photoTransformState.scale * 100)}%`;
  if (rtEl) rtEl.value = String(photoTransformState.rotateDeg);
  if (rtVal) rtVal.textContent = `${photoTransformState.rotateDeg}°`;
  if (flBtn) flBtn.classList.toggle('active-tool', photoTransformState.flipH);
}

function applyPhotoTransformPreview() {
  if (!transformBaseCutCanvas) captureTransformBaseSnapshot();
  const drawTransformed = (src, dstCtx) => {
    dstCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    dstCtx.save();
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = 'high';
    dstCtx.translate(WORK_SIZE / 2, WORK_SIZE / 2);
    dstCtx.rotate((photoTransformState.rotateDeg * Math.PI) / 180);
    dstCtx.scale(photoTransformState.flipH ? -photoTransformState.scale : photoTransformState.scale, photoTransformState.scale);
    dstCtx.drawImage(src, -WORK_SIZE / 2, -WORK_SIZE / 2, WORK_SIZE, WORK_SIZE);
    dstCtx.restore();
  };
  drawTransformed(transformBaseCutCanvas, cutoutCtx);
  if (transformBaseOrigCanvas && originalPhotoCanvas) {
    drawTransformed(transformBaseOrigCanvas, originalPhotoCanvas.getContext('2d'));
  }
  // サイズ・回転・左右反転に合わせて顔隠し座標もリアルタイム追従させる！
  if (transformBaseCensor && faceCensorState.mode && faceCensorState.mode !== 'none') {
    const half = WORK_SIZE * 0.5;
    let dx = (transformBaseCensor.x - half) * photoTransformState.scale;
    const dy = (transformBaseCensor.y - half) * photoTransformState.scale;
    if (photoTransformState.flipH) dx = -dx;
    const rad = (photoTransformState.rotateDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    faceCensorState.x = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(half + dx * cos - dy * sin)));
    faceCensorState.y = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(half + dx * sin + dy * cos)));
    faceCensorState.r = Math.max(36, Math.min(240, Math.round((transformBaseCensor.r || 96) * photoTransformState.scale)));
    const baseAng = transformBaseCensor.angleDeg || 0;
    faceCensorState.angleDeg = Math.max(-75, Math.min(75, Math.round((photoTransformState.flipH ? -baseAng : baseAng) + photoTransformState.rotateDeg)));
    syncFaceCensorUI();
  }
  scheduleLiveBorderAndStats(60);
}

function renderCutoutPreviewSummary() {
  if (!previewSummaryCtx || !previewSummaryCanvas) return;
  const pw = previewSummaryCanvas.width;
  const ph = previewSummaryCanvas.height;
  previewSummaryCtx.clearRect(0, 0, pw, ph);
  previewSummaryCtx.imageSmoothingEnabled = true;
  previewSummaryCtx.imageSmoothingQuality = 'high';
  previewSummaryCtx.drawImage(borderBackdropCanvas, 0, 0, pw, ph);
  previewSummaryCtx.drawImage(cutoutCanvas, 0, 0, pw, ph);
  previewSummaryCtx.drawImage(censorCanvas, 0, 0, pw, ph);
}

function updateUndoRedoButtons() {
  const uBtn = document.getElementById('btn-undo-cutout');
  const rBtn = document.getElementById('btn-redo-cutout');
  if (uBtn) uBtn.disabled = undoStack.length === 0;
  if (rBtn) rBtn.disabled = redoStack.length === 0;
}

function syncCutoutEditModeUI() {
  const saveLbl = document.getElementById('btn-save-fighter-label');
  const copyBtn = document.getElementById('btn-save-fighter-as-new');
  const backSpan = document.querySelector('#btn-close-cutout span');
  const target = editingFighterId ? deck.find((f) => f.id === editingFighterId) : null;
  if (backSpan) {
    backSpan.textContent = (returnScreenFromCutout === 'screen-deck') ? 'デッキへ戻る' : 'ロビーへ戻る';
  }
  if (target) {
    if (saveLbl) saveLbl.textContent = '変更を上書き保存！';
    if (copyBtn) copyBtn.classList.remove('hidden');
  } else {
    if (saveLbl) saveLbl.textContent = 'デッキに保存！';
    if (copyBtn) copyBtn.classList.add('hidden');
  }
}

function openPhotoEditorStudio(initialTab = 'cut', customStatusText = null) {
  const statusEl = document.getElementById('photo-editor-status');
  if (statusEl) {
    statusEl.textContent = customStatusText || '拡大して細かく切抜・顔隠しを編集！';
  }
  studioEntryBackup = {
    cut: (() => {
      const c = document.createElement('canvas');
      c.width = WORK_SIZE; c.height = WORK_SIZE;
      c.getContext('2d').drawImage(cutoutCanvas, 0, 0);
      return c;
    })(),
    orig: originalPhotoCanvas ? (() => {
      const c = document.createElement('canvas');
      c.width = WORK_SIZE; c.height = WORK_SIZE;
      c.getContext('2d').drawImage(originalPhotoCanvas, 0, 0);
      return c;
    })() : null,
    censor: { ...faceCensorState }
  };
  undoStack = [];
  redoStack = [];
  updateUndoRedoButtons();
  resetEditorZoomView();
  setPhotoEditorTab(initialTab);
  syncFaceCensorUI();
  refreshLiveBorderAndStats();
  showScreen('screen-photo-editor');
  requestAnimationFrame(() => applyEditorZoomTransform());
}

async function closePhotoEditorStudio(applyChanges = true) {
  if (!applyChanges && studioEntryBackup) {
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(studioEntryBackup.cut, 0, 0);
    if (studioEntryBackup.orig && originalPhotoCanvas) {
      originalPhotoCanvas.getContext('2d').clearRect(0, 0, WORK_SIZE, WORK_SIZE);
      originalPhotoCanvas.getContext('2d').drawImage(studioEntryBackup.orig, 0, 0);
    }
    faceCensorState = { ...studioEntryBackup.censor };
    syncFaceCensorUI();
  }
  studioEntryBackup = null;
  transformBaseCutCanvas = null;
  transformBaseOrigCanvas = null;

  // 変顔／デッキ全身の詳細編集モードから戻る場合（作成画面・デッキ画面・手動切抜の全対応！）
  if (hurtFaceEditContext) {
    const hCtx = hurtFaceEditContext;
    hurtFaceEditContext = null;

    if (hCtx.mode === 'cutout' || hCtx.mode === 'cutout-manual') {
      if (applyChanges) {
        const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
        const finalSrc = hasFaceCensor
          ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
          : cutoutCanvas;
        if (hCtx.mode === 'cutout-manual') {
          const outFace = packManualEditedCanvasToHeadPart(finalSrc, 256);
          if (hurtFaceOnlySource) { hurtFaceOnlySource.width = 0; hurtFaceOnlySource.height = 0; }
          if (hurtFaceOrigSource) { hurtFaceOrigSource.width = 0; hurtFaceOrigSource.height = 0; }
          hurtFaceOnlySource = outFace;
          hurtFaceOrigSource = originalPhotoCanvas ? cloneCanvasToWork(originalPhotoCanvas) : null;
          hurtCutoutSource = null;
          syncHurtFaceUI('手動編集済', outFace.toDataURL('image/png'));
        } else if (hCtx.isFaceOnly) {
          const outFace = document.createElement('canvas');
          outFace.width = 256;
          outFace.height = 256;
          const octx = outFace.getContext('2d');
          octx.imageSmoothingEnabled = true;
          octx.imageSmoothingQuality = 'high';
          octx.drawImage(finalSrc, 0, 0, 256, 256);
          outFace._cropHalfRatio = hurtFaceOnlySource?._cropHalfRatio || HEAD_CROP_HALF_RATIO;
          outFace._hasFullHead = true;
          if (hurtFaceOnlySource) { hurtFaceOnlySource.width = 0; hurtFaceOnlySource.height = 0; }
          hurtFaceOnlySource = outFace;
          syncHurtFaceUI('詳細編集済', outFace.toDataURL('image/png'));
        } else {
          const outFull = cloneCanvasToWork(finalSrc);
          if (hurtCutoutSource) { hurtCutoutSource.width = 0; hurtCutoutSource.height = 0; }
          hurtCutoutSource = outFull;
          syncHurtFaceUI('詳細編集済', outFull.toDataURL('image/png'));
        }
        if (finalSrc !== cutoutCanvas) {
          finalSrc.width = 0; finalSrc.height = 0;
        }
        playSE('confirm', 0.8);
        showShareToast('変顔の編集を反映しました！');
      }
      // 退避していたキャラ本体一式を完全に復元！
      const bk = hCtx.bodyBackup;
      if (bk) {
        cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
        if (bk.cut) { cutoutCtx.drawImage(bk.cut, 0, 0); bk.cut.width = 0; bk.cut.height = 0; }
        originalPhotoCanvas = bk.orig;
        initialAICutCanvas = bk.initCut;
        masterInitialCutCanvas = bk.masterCut;
        masterInitialOrigCanvas = bk.masterOrig;
        currentMaskObj = bk.maskObj;
        faceCensorState = { ...bk.censor };
        syncFaceCensorUI();
      }
      refreshLiveBorderAndStats();
      showScreen('screen-cutout');
      requestAnimationFrame(() => fitPoseGachaOneLine());
      return;
    }

    if (hCtx.mode === 'deck-manual') {
      if (applyChanges) {
        const target = deck[hCtx.fighterIdx];
        if (target) {
          const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
          const finalSrc = hasFaceCensor
            ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
            : cutoutCanvas;
          const headPart = packManualEditedCanvasToHeadPart(finalSrc, 256);
          if (finalSrc !== cutoutCanvas) { finalSrc.width = 0; finalSrc.height = 0; }
          const bodySrc = getFighterCleanDrawable(target) || getFighterDrawable(target, false);
          if (bodySrc) {
            const bodyWork = cloneCanvasToWork(bodySrc);
            const bodyFaceDet = await detectFaceRegionSmart(bodyWork, bodyWork);
            const composed = composeBodyWithHurtFace(bodyWork, headPart, bodyFaceDet);
            bodyWork.width = 0; bodyWork.height = 0;
            headPart.width = 0; headPart.height = 0;
            let finalHurtCanvas = composed;
            if (target.censorMeta && target.censorMeta.mode && target.censorMeta.mode !== 'none') {
              finalHurtCanvas = bakeFaceCensorToNewCanvas(composed, {
                ...target.censorMeta,
                x: bodyFaceDet.x,
                y: bodyFaceDet.y,
                r: bodyFaceDet.r
              });
              composed.width = 0; composed.height = 0;
            }
            const tempBuilt = buildStickerAndStats(finalHurtCanvas, {
              borderOpts: target.borderOpts || DEFAULT_BORDER_OPTS,
              censorMeta: target.censorMeta || null
            });
            finalHurtCanvas.width = 0; finalHurtCanvas.height = 0;
            ensureDeckBaseline(target);
            target.hurtDataUrl = tempBuilt.dataUrl;
            target.hurtImg = tempBuilt.img;
            target.hurtCanvas = tempBuilt.canvas;
            target.cleanHurtDataUrl = tempBuilt.cleanDataUrl;
            target.cleanHurtImg = tempBuilt.cleanImg;
            target.cleanHurtCanvas = tempBuilt.cleanCanvas;
            showingHurtPreview = true;
            markDeckTargetDirty(target);
            playSE('confirm', 0.85);
            showShareToast(`「${target.title}」の手動編集変顔を反映しました！（下の「変更を保存」で確定）`);
          }
        }
      }
      renderFullDeckScreen();
      showScreen('screen-deck');
      return;
    }

    if (hCtx.mode === 'deck-body') {
      if (applyChanges) {
        const target = deck[hCtx.fighterIdx];
        if (target) {
          const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
          const finalSrc = hasFaceCensor
            ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
            : cutoutCanvas;
          let detectedFace = null;
          try { detectedFace = await detectFaceRegionSmart(finalSrc, finalSrc); } catch (_) {}
          const built = buildStickerAndStats(finalSrc, {
            id: target.id,
            customTitle: target.title,
            allowShare: target.allowShare !== false,
            borderOpts: target.borderOpts || DEFAULT_BORDER_OPTS,
            quips: target.quips,
            faceBox: detectedFace || target.faceBox || null,
            censorMeta: hasFaceCensor ? { ...faceCensorState } : (target.censorMeta || null)
          });
          if (finalSrc !== cutoutCanvas) { finalSrc.width = 0; finalSrc.height = 0; }
          ensureDeckBaseline(target);
          target.dataUrl = built.dataUrl;
          target.img = built.img;
          target.canvas = built.canvas;
          target.cleanDataUrl = built.cleanDataUrl;
          target.cleanImg = built.cleanImg;
          target.cleanCanvas = built.cleanCanvas;
          target.stats = built.stats;
          target.hull = built.hull;
          target.poseReason = built.poseReason;
          target.faceBox = built.faceBox;
          if (hasFaceCensor) target.censorMeta = { ...faceCensorState };
          showingHurtPreview = false;
          markDeckTargetDirty(target);
          playSE('confirm', 0.85);
          showShareToast(`「${target.title}」の全身編集を反映しました！（下の「変更を保存」で確定）`);
        }
      }
      renderFullDeckScreen();
      showScreen('screen-deck');
      return;
    }

    if (hCtx.mode === 'deck') {
      if (applyChanges) {
        const target = deck[hCtx.fighterIdx];
        if (target) {
          const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
          const finalSrc = hasFaceCensor
            ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
            : cutoutCanvas;
          const tempBuilt = buildStickerAndStats(finalSrc, {
            borderOpts: target.borderOpts || DEFAULT_BORDER_OPTS,
            censorMeta: target.censorMeta || null
          });
          if (finalSrc !== cutoutCanvas) {
            finalSrc.width = 0; finalSrc.height = 0;
          }
          ensureDeckBaseline(target);
          target.hurtDataUrl = tempBuilt.dataUrl;
          target.hurtImg = tempBuilt.img;
          target.hurtCanvas = tempBuilt.canvas;
          target.cleanHurtDataUrl = tempBuilt.cleanDataUrl;
          target.cleanHurtImg = tempBuilt.cleanImg;
          target.cleanHurtCanvas = tempBuilt.cleanCanvas;
          showingHurtPreview = true;
          markDeckTargetDirty(target);
          playSE('confirm', 0.85);
          showShareToast(`「${target.title}」の変顔詳細編集を反映しました！（下の「変更を保存」で確定）`);
        }
      }
      renderFullDeckScreen();
      showScreen('screen-deck');
      return;
    }
  }

  // 格ゲー技ポーズの詳細編集モードから戻る場合は、ドラフト反映してデッキ画面へ復帰（「変更を保存」で確定）
  if (actionPoseEditContext) {
    const ctxInfo = actionPoseEditContext;
    actionPoseEditContext = null;
    if (applyChanges) {
      const target = deck[ctxInfo.fighterIdx];
      if (target) {
        const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
        const finalSrc = hasFaceCensor
          ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
          : cutoutCanvas;
        const sticker = await buildActionPoseSticker(finalSrc, currentEditorBorderOpts());
        if (finalSrc !== cutoutCanvas) {
          finalSrc.width = 0; finalSrc.height = 0;
        }
        ensureDeckBaseline(target);
        if (!target.actionDataUrls) target.actionDataUrls = {};
        if (!target.actionImgs) target.actionImgs = {};
        target.actionDataUrls[ctxInfo.actKey] = sticker.dataUrl;
        target.actionImgs[ctxInfo.actKey] = sticker.img;
        markDeckTargetDirty(target);
        showShareToast(`【${ACTION_POSE_LABELS[ctxInfo.actKey] || ctxInfo.actKey}】技ポーズを反映しました！（下の「変更を保存」で確定）`);
      }
    }
    renderFullDeckScreen();
    showScreen('screen-deck');
    return;
  }

  refreshLiveBorderAndStats();
  showScreen('screen-cutout');
  requestAnimationFrame(() => fitPoseGachaOneLine());
}

let faceCensorState = {
  mode: 'none',       // 'none' | 'mosaic' | 'bar' | 'sunglasses' | 'smile'
  x: WORK_SIZE / 2,
  y: Math.round(WORK_SIZE * 0.25),
  r: 96,
  blockSize: 24,
  angleDeg: 0,
  autoDetected: false
};
let draggingFaceCensor = false;
let faceDragOffsetX = 0;
let faceDragOffsetY = 0;

function renderLiveFaceCensorLayer() {
  censorCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  if (faceCensorState.mode && faceCensorState.mode !== 'none') {
    drawFaceCensorEffect(censorCtx, cutoutCanvas, faceCensorState);
  }
}

function syncFaceCensorUI() {
  document.querySelectorAll('.face-censor-btn').forEach((b) => {
    b.classList.toggle('active-tool', b.dataset.cmode === faceCensorState.mode);
  });
  const active = faceCensorState.mode !== 'none';
  document.getElementById('face-censor-controls')?.classList.toggle('hidden', !active);
  document.getElementById('face-mosaic-coarse-row')?.classList.toggle('hidden', faceCensorState.mode !== 'mosaic');
  document.getElementById('face-angle-row')?.classList.toggle('hidden', faceCensorState.mode === 'mosaic');

  document.getElementById('face-censor-size').value = String(faceCensorState.r);
  document.getElementById('face-censor-size-val').textContent = String(faceCensorState.r);
  document.getElementById('face-censor-block').value = String(faceCensorState.blockSize);
  document.getElementById('face-censor-block-val').textContent = String(faceCensorState.blockSize);
  document.getElementById('face-censor-angle').value = String(faceCensorState.angleDeg);
  document.getElementById('face-censor-angle-val').textContent = `${faceCensorState.angleDeg}°`;

  renderLiveFaceCensorLayer();
  renderBrushCursorOverlay();
}

let originalPhotoCanvas = null;
let initialAICutCanvas = null;
let currentMaskObj = null;
let hurtCutoutSource = null;
let hurtFaceOnlySource = null;
let hurtFaceOrigSource = null;
function syncHurtFaceUI(labelText = null, faceThumbUrl = null) {
  const badge = document.getElementById('hurt-photo-badge');
  const badgeActive = document.getElementById('hurt-photo-badge-active');
  const emptyRow = document.getElementById('cutout-hurt-empty-row');
  const stageCol = document.getElementById('cutout-hurt-stage-col');
  const thumb = document.getElementById('hurt-face-thumb');
  const editBtn = document.getElementById('btn-edit-hurt-face-cutout');
  const clearBtn = document.getElementById('btn-clear-hurt-face');
  const hasHurt = Boolean(hurtFaceOnlySource || hurtCutoutSource);
  if (labelText !== null) {
    if (badge) badge.textContent = labelText;
    if (badgeActive) badgeActive.textContent = labelText;
  }
  if (emptyRow) emptyRow.classList.toggle('hidden', hasHurt);
  if (stageCol) stageCol.classList.toggle('hidden', !hasHurt);
  if (thumb) {
    if (faceThumbUrl) {
      thumb.src = faceThumbUrl;
      thumb.classList.remove('hidden');
    } else if (!hasHurt) {
      thumb.removeAttribute('src');
      thumb.classList.add('hidden');
    }
  }
  if (editBtn) {
    editBtn.classList.toggle('hidden', !hasHurt);
  }
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', !hasHurt);
  }
}

let brushMode = 'erase';
let brushShape = 'circle';
let barAngleDeg = 0;
let isDrawing = false;
let lastPt = null;
let hoverPt = { x: WORK_SIZE / 2, y: WORK_SIZE / 2, visible: false };
let previewDebounceTimer = null;

function currentEditorBorderOpts() {
  // システム自動標準縁取りへ統一（ポーズ輪郭を活かす極薄白フチ）
  return { ...DEFAULT_BORDER_OPTS };
}

function syncBorderControlsUI() {
  // 白フチ設定UI撤去・システム自動縁取り統一のため処理不要
}

function refreshLiveBorderAndStats() {
  renderLiveFaceCensorLayer();
  renderLiveBorderBackdrop(cutoutCanvas, borderBackdropCanvas, currentEditorBorderOpts());
  renderCutoutPreviewSummary();

  const res = analyzePoseStats(cutoutCanvas);
  const customName = document.getElementById('fighter-custom-name')?.value?.trim();
  document.getElementById('live-pose-title').textContent = customName || res.autoTitle;
  document.getElementById('live-pose-reason').textContent = res.reason;

  document.getElementById('c-bar-weight').style.width = `${res.stats.weight}%`;
  document.getElementById('c-bar-power').style.width = `${res.stats.power}%`;
  document.getElementById('c-bar-speed').style.width = `${res.stats.speed}%`;
  document.getElementById('c-bar-spin').style.width = `${res.stats.spin}%`;
  document.getElementById('c-val-weight').textContent = res.stats.weight;
  document.getElementById('c-val-power').textContent = res.stats.power;
  document.getElementById('c-val-speed').textContent = res.stats.speed;
  document.getElementById('c-val-spin').textContent = res.stats.spin;

  const spBadge = document.getElementById('live-sp-badge');
  if (spBadge) {
    const spProf = getFighterSpProfile({ stats: res.stats });
    spBadge.textContent = `必殺：${spProf.short}`;
    spBadge.style.setProperty('--sp-accent', spProf.color);
  }
}

function scheduleLiveBorderAndStats(delayMs = 90) {
  if (previewDebounceTimer) clearTimeout(previewDebounceTimer);
  previewDebounceTimer = setTimeout(refreshLiveBorderAndStats, delayMs);
}

function pushUndoSnapshot() {
  const snap = document.createElement('canvas');
  snap.width = WORK_SIZE;
  snap.height = WORK_SIZE;
  snap.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  undoStack.push(snap);
  if (undoStack.length > 20) undoStack.shift();
  redoStack = [];
  updateUndoRedoButtons();
}

function openCutoutEditor(editDeckIndex = null) {
  // 作成画面を開いた裏で軽量NSFWモデルを先読みキャッシュ（初期画面のロード速度には影響0）
  import('./nsfw_guard.js').then((m) => m.preloadNsfwGuard?.()).catch(() => {});
  const targetFighter = (typeof editDeckIndex === 'number' && deck[editDeckIndex]) ? deck[editDeckIndex] : null;
  editingFighterId = targetFighter ? targetFighter.id : null;
  hasCutoutPhoto = Boolean(targetFighter);
  hideCutoutErrorBanner();
  resetPhotoFileInputs();

  originalPhotoCanvas = null;
  initialAICutCanvas = null;
  masterInitialCutCanvas = null;
  masterInitialOrigCanvas = null;
  currentMaskObj = null;
  hurtCutoutSource = null;
  hurtFaceOnlySource = null;
  if (hurtFaceOrigSource) { hurtFaceOrigSource.width = 0; hurtFaceOrigSource.height = 0; }
  hurtFaceOrigSource = null;
  syncHurtFaceUI('未登録（自動）', null);
  undoStack = [];
  redoStack = [];
  transformBaseCutCanvas = null;
  transformBaseOrigCanvas = null;
  faceCensorState = { mode: 'none', x: WORK_SIZE / 2, y: Math.round(WORK_SIZE * 0.25), r: 96, blockSize: 24, angleDeg: 0, autoDetected: false };
  document.getElementById('ai-threshold-row')?.classList.add('hidden');
  document.getElementById('chroma-controls-row')?.classList.add('hidden');

  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.imageSmoothingEnabled = true;
  cutoutCtx.imageSmoothingQuality = 'high';

  if (targetFighter) {
    const baseSrc = getFighterCleanDrawable(targetFighter) || getFighterDrawable(targetFighter, false);
    if (baseSrc) {
      cutoutCtx.drawImage(baseSrc, 0, 0, WORK_SIZE, WORK_SIZE);
      const copyOrig = document.createElement('canvas');
      copyOrig.width = WORK_SIZE; copyOrig.height = WORK_SIZE;
      copyOrig.getContext('2d').drawImage(baseSrc, 0, 0, WORK_SIZE, WORK_SIZE);
      originalPhotoCanvas = copyOrig;
      const copyInit = document.createElement('canvas');
      copyInit.width = WORK_SIZE; copyInit.height = WORK_SIZE;
      copyInit.getContext('2d').drawImage(baseSrc, 0, 0, WORK_SIZE, WORK_SIZE);
      initialAICutCanvas = copyInit;
      captureMasterInitialSnapshot();
    }
    const existingHurt = targetFighter.cleanHurtImg || targetFighter.cleanHurtCanvas || targetFighter.hurtImg || targetFighter.hurtCanvas;
    if (existingHurt) {
      const hc = document.createElement('canvas');
      hc.width = WORK_SIZE; hc.height = WORK_SIZE;
      hc.getContext('2d').drawImage(existingHurt, 0, 0, WORK_SIZE, WORK_SIZE);
      hurtCutoutSource = hc;
      syncHurtFaceUI('登録済', null);
    } else {
      syncHurtFaceUI('未登録（自動）', null);
    }
    document.getElementById('fighter-custom-name').value = targetFighter.title || '';
    const allowShareEl = document.getElementById('chk-allow-share');
    if (allowShareEl) allowShareEl.checked = targetFighter.allowShare !== false;
    document.getElementById('cutout-status').textContent = `「${targetFighter.title}」を再編集中！詳細編集で拡大修正や顔隠しができます`;
  } else {
    document.getElementById('hurt-photo-badge').textContent = '未登録（自動）';
    document.getElementById('fighter-custom-name').value = '';
    document.getElementById('cutout-status').textContent = '撮影または写真選択でAI自動切り抜き！';
    const baseSrc = getFighterCleanDrawable(getP1Fighter());
    if (baseSrc) cutoutCtx.drawImage(baseSrc, 0, 0, WORK_SIZE, WORK_SIZE);
  }

  syncBorderControlsUI();
  syncFaceCensorUI();
  syncCutoutEditModeUI();
  syncCutoutPhotoVisibility();
  setCutoutMobileTab('capture');
  overlayCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  refreshLiveBorderAndStats();
  showScreen('screen-cutout');
  requestAnimationFrame(() => fitPoseGachaOneLine());
}

document.getElementById('btn-open-photo-editor')?.addEventListener('click', () => {
  openPhotoEditorStudio('cut');
});
document.getElementById('cutout-preview-box')?.addEventListener('click', () => {
  playSE('pop', 0.8);
  openPhotoEditorStudio('cut');
});
document.getElementById('btn-photo-editor-cancel')?.addEventListener('click', () => {
  closePhotoEditorStudio(false);
});
document.getElementById('btn-photo-editor-done')?.addEventListener('click', () => {
  closePhotoEditorStudio(true);
});
document.querySelectorAll('.photo-etab').forEach((btn) => {
  btn.addEventListener('click', () => {
    playSE('pop', 0.72);
    setPhotoEditorTab(btn.dataset.etab);
  });
});

// ズームリセット＆移動操作（PC：Spaceキー長押し／右ドラッグ／移動トグルでいつでも自由移動！）
document.getElementById('btn-editor-zoom-reset')?.addEventListener('click', () => {
  resetEditorZoomView();
});
document.getElementById('btn-editor-pan-toggle')?.addEventListener('click', () => {
  editorPanMode = !editorPanMode;
  applyEditorZoomTransform();
});
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  if (!document.getElementById('screen-photo-editor')?.classList.contains('active')) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
  e.preventDefault();
  if (!spaceKeyPanHeld) {
    spaceKeyPanHeld = true;
    applyEditorZoomTransform();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  if (spaceKeyPanHeld) {
    spaceKeyPanHeld = false;
    applyEditorZoomTransform();
  }
});

// 写真本体の拡大縮小・回転・反転・中央フィット
document.getElementById('photo-scale-slider')?.addEventListener('input', (e) => {
  if (!transformBaseCutCanvas) captureTransformBaseSnapshot();
  photoTransformState.scale = Number(e.target.value) / 100;
  syncPhotoTransformSliders();
  applyPhotoTransformPreview();
});
document.getElementById('photo-rotate-slider')?.addEventListener('input', (e) => {
  if (!transformBaseCutCanvas) captureTransformBaseSnapshot();
  photoTransformState.rotateDeg = Number(e.target.value);
  syncPhotoTransformSliders();
  applyPhotoTransformPreview();
});
document.getElementById('btn-photo-flip-h')?.addEventListener('click', () => {
  if (!transformBaseCutCanvas) captureTransformBaseSnapshot();
  pushUndoSnapshot();
  photoTransformState.flipH = !photoTransformState.flipH;
  syncPhotoTransformSliders();
  applyPhotoTransformPreview();
});
document.getElementById('btn-photo-transform-reset')?.addEventListener('click', () => {
  pushUndoSnapshot();
  const restoreCut = masterInitialCutCanvas || initialAICutCanvas || transformBaseCutCanvas;
  if (restoreCut) {
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(restoreCut, 0, 0, WORK_SIZE, WORK_SIZE);
  }
  if (masterInitialOrigCanvas && originalPhotoCanvas) {
    const octx = originalPhotoCanvas.getContext('2d');
    octx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    octx.drawImage(masterInitialOrigCanvas, 0, 0, WORK_SIZE, WORK_SIZE);
  }
  captureTransformBaseSnapshot();
  resetEditorZoomView();
  if (faceCensorState.mode !== 'none') {
    faceCensorState.autoDetected = false;
    runAutoFaceDetectOnCurrentImage(false);
  }
  refreshLiveBorderAndStats();
  showShareToast('取り込んだ本来の写真状態にリセットしました！');
});
document.getElementById('btn-photo-auto-fit')?.addEventListener('click', () => {
  pushUndoSnapshot();
  const imgData = cutoutCtx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data;
  let minX = WORK_SIZE, minY = WORK_SIZE, maxX = 0, maxY = 0;
  for (let y = 0; y < WORK_SIZE; y += 2) {
    for (let x = 0; x < WORK_SIZE; x += 2) {
      if (imgData[(y * WORK_SIZE + x) * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return;
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const span = WORK_SIZE * 0.86;
  const fitScale = Math.min(span / bw, span / bh);
  const dw = bw * fitScale;
  const dh = bh * fitScale;
  const dx = (WORK_SIZE - dw) / 2;
  const dy = (WORK_SIZE - dh) / 2;

  const snapCut = document.createElement('canvas');
  snapCut.width = WORK_SIZE; snapCut.height = WORK_SIZE;
  snapCut.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(snapCut, minX, minY, bw, bh, dx, dy, dw, dh);

  if (originalPhotoCanvas) {
    const snapOrig = document.createElement('canvas');
    snapOrig.width = WORK_SIZE; snapOrig.height = WORK_SIZE;
    snapOrig.getContext('2d').drawImage(originalPhotoCanvas, 0, 0);
    const octx = originalPhotoCanvas.getContext('2d');
    octx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    octx.drawImage(snapOrig, minX, minY, bw, bh, dx, dy, dw, dh);
  }
  captureTransformBaseSnapshot();
  if (faceCensorState.mode !== 'none') {
    faceCensorState.autoDetected = false;
    runAutoFaceDetectOnCurrentImage(false);
  }
  refreshLiveBorderAndStats();
  showShareToast('キャラを中央・最適サイズに自動フィットしました！');
});
document.getElementById('fighter-custom-name')?.addEventListener('input', () => {
  scheduleLiveBorderAndStats(120);
});

document.getElementById('btn-close-cutout').addEventListener('click', () => {
  updateLobbyCounts();
  showScreen(returnScreenFromCutout);
  if (returnScreenFromCutout === 'screen-game-prep') renderGamePrepScreen();
  if (returnScreenFromCutout === 'screen-deck') renderFullDeckScreen();
});

document.querySelectorAll('.bg-swatch').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.bg-swatch').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const vp = document.getElementById('cutout-viewport');
    vp.classList.remove('bg-green', 'bg-dark');
    if (btn.dataset.bg === 'green') vp.classList.add('bg-green');
    if (btn.dataset.bg === 'dark') vp.classList.add('bg-dark');
  });
});

function setActiveCutoutEnginePill(engineId) {
  document.getElementById('btn-ai-human')?.classList.toggle('active-tool', engineId === 'human-ai');
  document.getElementById('btn-ai-hd')?.classList.toggle('active-tool', engineId === 'hd-ai');
  document.getElementById('btn-cut-passthrough')?.classList.toggle('active-tool', engineId === 'passthrough-png');
  document.getElementById('btn-cut-chroma')?.classList.toggle('active-tool', engineId === 'chroma-key');
  document.getElementById('ai-threshold-row')?.classList.toggle('hidden', engineId !== 'human-ai' || !currentMaskObj);
  document.getElementById('chroma-controls-row')?.classList.toggle('hidden', engineId !== 'chroma-key');
}

async function runAutoFaceDetectOnCurrentImage(showToast = false) {
  const mySeq = ++faceDetectSeq;
  const detectBtn = document.getElementById('btn-detect-face-ai');
  const prevBtnText = detectBtn ? detectBtn.textContent : '顔位置を自動検出';
  if (detectBtn) {
    detectBtn.disabled = true;
    detectBtn.textContent = '顔を検出中...';
  }
  try {
    const det = await detectFaceRegionSmart(originalPhotoCanvas, cutoutCanvas);
    if (mySeq !== faceDetectSeq) return; // 後続の検出リクエストがあれば古い結果を破棄
    faceCensorState.x = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(det.x)));
    faceCensorState.y = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(det.y)));
    faceCensorState.r = Math.max(36, Math.min(240, Math.round(det.r)));
    faceCensorState.angleDeg = Math.max(-35, Math.min(35, Math.round(det.angleDeg || 0)));
    faceCensorState.eyeOffsetY = typeof det.eyeOffsetY === 'number' ? det.eyeOffsetY : -0.10;
    faceCensorState.autoDetected = true;
    syncFaceCensorUI();
    if (showToast) {
      const msg = det.detectedBy === 'ai-face-mesh'
        ? '🎯 478点AI顔メッシュが目元・傾きまで自動検出しました！（ドラッグ微調整OK）'
        : (det.detectedBy === 'ai-pose'
          ? '🎯 全身骨格AIが顔の位置・傾きを自動検出しました！（ドラッグ微調整OK）'
          : (det.detectedBy === 'ai-face'
            ? '🎯 AIが顔の位置を自動検出しました！（ドラッグで微調整もOK）'
            : '🎯 頭部位置を自動推定しました！黄色枠をドラッグして微調整できます'));
      showShareToast(msg);
    }
  } finally {
    if (detectBtn && mySeq === faceDetectSeq) {
      detectBtn.disabled = false;
      detectBtn.textContent = prevBtnText === '顔を検出中...' ? '顔位置を自動検出' : prevBtnText;
    }
  }
}

function showCutoutErrorBanner(msg) {
  const banner = document.getElementById('cutout-error-banner');
  const txt = document.getElementById('cutout-error-msg');
  if (txt && msg) txt.textContent = msg;
  if (banner) banner.classList.remove('hidden');
}

function hideCutoutErrorBanner() {
  document.getElementById('cutout-error-banner')?.classList.add('hidden');
}

function resetPhotoFileInputs() {
  const cam = document.getElementById('camera-input');
  const fileIn = document.getElementById('photo-input');
  if (cam) cam.value = '';
  if (fileIn) fileIn.value = '';
}

async function processSelectedPhoto(file) {
  if (!file) return;
  const status = document.getElementById('cutout-status');
  hideCutoutErrorBanner();
  status.textContent = '端末内AIで画像の安全性を確認中...';
  try {
    const safety = await verifyUserPhotoSafety(file, {
      onStatus: (m) => { status.textContent = m; },
      showCutoutBanner: true
    });
    if (!safety.ok) {
      resetPhotoFileInputs();
      if (!editingFighterId) {
        hasCutoutPhoto = false;
        syncCutoutPhotoVisibility();
      }
      status.textContent = '不適切な可能性のある画像のため取り込みを中止しました';
      return;
    }
    status.textContent = '高画質（1024px）で画像を解析＆切り抜き中...';
    const res = await autoCutoutHuman(file, (msg) => { status.textContent = msg; });
    const subjectCheck = validateCutoutHasSubject(res.cutCanvas, res.engine);
    if (!subjectCheck.ok) {
      resetPhotoFileInputs();
      if (!editingFighterId) {
        hasCutoutPhoto = false;
        syncCutoutPhotoVisibility();
      }
      showCutoutErrorBanner(subjectCheck.message);
      status.textContent = '切り抜ける人物が見つかりませんでした。別の写真を取り込んでください';
      playSE('buzz', 0.85);
      showShareToast(subjectCheck.message);
      return;
    }

    originalPhotoCanvas = res.originalCanvas;
    initialAICutCanvas = res.cutCanvas;
    currentMaskObj = res.maskObj;
    undoStack = [];
    faceCensorState.autoDetected = false;

    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(res.cutCanvas, 0, 0);
    hasCutoutPhoto = true;
    captureMasterInitialSnapshot();
    syncCutoutPhotoVisibility();
    resetPhotoFileInputs();

    document.getElementById('ai-mask-threshold').value = '40';
    setActiveCutoutEnginePill(res.engine);
    if (faceCensorState.mode !== 'none') {
      await runAutoFaceDetectOnCurrentImage(false);
    }
    refreshLiveBorderAndStats();
    requestAnimationFrame(() => fitPoseGachaOneLine());
    status.textContent = res.engine === 'passthrough-png'
      ? '✨ 透過PNG（VTuber立ち絵／イラスト）を無劣化でそのまま取り込みました！'
      : '切り抜き完了！「詳細編集」から拡大修正や顔隠しもできます';
  } catch (_) {
    resetPhotoFileInputs();
    const errMsg = '写真の読み込み・切り抜きに失敗しました。別の写真でもう一度お試しください！';
    showCutoutErrorBanner(errMsg);
    status.textContent = errMsg;
    playSE('buzz', 0.85);
  }
}

document.getElementById('camera-input').addEventListener('change', (e) => {
  const inputEl = e.target;
  const file = inputEl.files?.[0];
  const purpose = inputEl.dataset.purpose || 'body';
  inputEl.dataset.purpose = 'body';
  if (!file) return;
  if (purpose === 'body-deck') {
    applyDeckBodyPhotoFile(file);
  } else if (purpose.startsWith('act-deck:')) {
    applyDeckActionPoseFile(purpose.split(':')[1], file);
  } else {
    processSelectedPhoto(file);
  }
});

// =========================================================
// 🎲 ムチャぶりお題ポーズガチャ（必ず1行に収まる爆笑バカお題 全36種！）
// =========================================================
const POSE_GACHA_LIST = [
  { prompt: 'タンスの角に小指をぶつけた瞬間', nick: '小指粉砕マン' },
  { prompt: '全力のジャンピング土下座！', nick: '空中土下座王' },
  { prompt: '空から着地したスーパーヒーロー', nick: '着地ヒーロー' },
  { prompt: '重力に敗北した片足フラミンゴ', nick: '限界フラミンゴ' },
  { prompt: '謎の中国拳法の最終奥義！', nick: '謎拳法の達人' },
  { prompt: '強風で傘が裏返った会社員', nick: '暴風雨マン' },
  { prompt: 'UFOに吸い上げられる途中', nick: 'UFO誘拐中' },
  { prompt: '食パンくわえて遅刻ダッシュ！', nick: '遅刻ダッシュ' },
  { prompt: '歌舞伎の全力「見得」ポーズ', nick: '全力歌舞伎' },
  { prompt: 'ボディビル審査員へ全力アピール', nick: '仕上がってる人' },
  { prompt: 'バナナの皮で盛大にズッコケ！', nick: '芸術ズッコケ' },
  { prompt: '目薬を差す瞬間の半開き顔', nick: '目薬半開き' },
  { prompt: '熱湯風呂に押される0.2秒前', nick: '押すなよ絶対' },
  { prompt: '昭和アイドルの決めウィンク！', nick: '昭和スター' },
  { prompt: 'ゾンビ映画で最初に噛まれる人', nick: '村人ゾンビA' },
  { prompt: '見えない壁のパントマイム', nick: '見えない壁' },
  { prompt: '推しライブ最前列の神席歓喜！', nick: '限界歓喜オタ' },
  { prompt: '相撲の土俵入り・全力四股踏み', nick: '破壊の四股踏み' },
  { prompt: 'バレエ白鳥の湖（顔は超真顔）', nick: '真顔の白鳥' },
  { prompt: '雷に打たれて骨が透けた瞬間', nick: '感電ビリビリ' },
  // もっとバカみたいなお題を大量追加！
  { prompt: '全力コマネチ！（恥は捨てろ）', nick: 'コマネチ王' },
  { prompt: '限界エビ反りイナバウアー！', nick: 'エビ反り怪人' },
  { prompt: '必殺カンチョー発射0.1秒前！', nick: '必殺カンチョー' },
  { prompt: '白目むいて立ったまま気絶！', nick: '立ち気絶マン' },
  { prompt: '床に這いつくばる謎の巨大虫', nick: '床這いムシ' },
  { prompt: '変質者じゃないよ必死ダンス！', nick: '無実ダンサー' },
  { prompt: '全力グリコで満面ゴールイン！', nick: '全力グリコ' },
  { prompt: '謎のジョジョ立ち風ドヤキメ！', nick: '謎立ちキメ男' },
  { prompt: 'トイレ限界5秒前の仁王立ち！', nick: '限界仁王立ち' },
  { prompt: 'おしりを突き出して全力挑発！', nick: '挑発ヒップ' },
  { prompt: '見えない巨人に殴られた瞬間！', nick: 'エア吹っ飛び' },
  { prompt: '空を飛ぶつもりで全力ジャンプ', nick: '飛べない鳥' },
  { prompt: '猫の威嚇ポーズ（シャーッ！）', nick: '激怒ネコ人間' },
  { prompt: '両手両足広げて空中で大の字！', nick: '空中大の字' },
  { prompt: 'ハトにパンを奪われた絶望顔', nick: 'パン被害者' },
  { prompt: '謎ヒーローの変身直前ポーズ！', nick: '変身寸前マン' }
];
let currentGachaIdx = 0;

// ポーズお題をPC・スマホどの画面幅でも絶対に1行に収める自動フィット関数
function fitPoseGachaOneLine() {
  const el = document.getElementById('pose-gacha-result');
  if (!el || el.clientWidth < 40) return;
  let sizePx = window.innerWidth <= 480 ? 15.5 : 17.5;
  el.style.fontSize = `${sizePx}px`;
  while (el.scrollWidth > el.clientWidth - 2 && sizePx > 10) {
    sizePx -= 0.5;
    el.style.fontSize = `${sizePx}px`;
  }
}
window.addEventListener('resize', () => {
  if (document.getElementById('screen-cutout')?.classList.contains('active')) {
    fitPoseGachaOneLine();
  }
  if (document.getElementById('screen-photo-editor')?.classList.contains('active')) {
    applyEditorZoomTransform();
  }
});

document.getElementById('btn-spin-pose-gacha').addEventListener('click', () => {
  let nextIdx = Math.floor(Math.random() * POSE_GACHA_LIST.length);
  if (nextIdx === currentGachaIdx) nextIdx = (nextIdx + 1) % POSE_GACHA_LIST.length;
  currentGachaIdx = nextIdx;
  const picked = POSE_GACHA_LIST[currentGachaIdx];
  const resEl = document.getElementById('pose-gacha-result');
  resEl.textContent = `お題：『${picked.prompt}』`;
  fitPoseGachaOneLine();
  gsap.fromTo(resEl, { scale: 0.88, rotation: -1.5 }, { scale: 1, rotation: 0, duration: 0.34, ease: 'elastic.out(1.2, 0.45)' });
  speakFastBrowserVoice(picked.prompt, false);
});

document.getElementById('btn-apply-gacha-name').addEventListener('click', () => {
  const picked = POSE_GACHA_LIST[currentGachaIdx] || POSE_GACHA_LIST[0];
  const nameInput = document.getElementById('fighter-custom-name');
  nameInput.value = picked.nick;
  refreshLiveBorderAndStats();
  showShareToast(`キャラ名に「${picked.nick}」をセットしました！`);
});

// 写真ポーズからバカっぽいユーモアあふれる名前を自動生成（全種最大12文字以内）
const FUNNY_POSE_NAME_POOLS = {
  power: [
    '顔面フルスイング番長', '理不尽ラリアット課長', '全力ゲンコツおじさん',
    '必殺チョップ職人', '気合いの空振り大将', '突撃！脳筋ミサイル',
    '破壊神たけし系', '熱血メガトン先輩', '張り手連打マシーン',
    '暴走ダイナマイト君', 'ど根性アッパー太郎', '伝説の鉄拳サラリー',
    'パワー系うっかりさん', '無敵の肘鉄マスター'
  ],
  weight: [
    'テコでも動かん岩男', 'どすこい不動産王', '重力に愛されすぎた人',
    '床ぶち抜き親方', '鋼鉄の腰おろし番長', '絶対どかない文鎮',
    '座布団クラッシャー', '重戦車おもち太郎', '踏ん張り限界突破丸',
    '人間テトラポッド', '土俵のラスボス感', 'どっしり貫禄センパイ',
    '不動明王ごっこ', '地球を押し下げる者'
  ],
  speed: [
    'マッハ割り込み太郎', '音速の帰宅部エース', '電光石火のすっぽん',
    '風切るスリム棒人間', '残像だけ置いてく男', '超特急！遅刻ギリギリ',
    'ツッコミ待ち弾丸野郎', 'シュッと消える忍者風', '爆速ペンシルミサイル',
    '光速の早弁マスター', '直立ロケット野郎', '秒速5センチの暴走',
    'すれ違いざまの怪人', '空気抵抗ゼロ人間'
  ],
  spin: [
    '手足バタバタ風車', '人間プロペラ大暴走', 'ぐるぐる洗濯機先輩',
    '遠心力で脳みそシェイク', '大の字トルネード男', '回転寿司の最終兵器',
    '暴れヒトデ特攻隊', 'うっかり大回転太郎', '荒ぶるバンザイ旋風',
    'コマ回し人間選手権', '四方八方へっぴり腰', '無制御スピン番長',
    'ゴロゴロ転がり魔人', '宇宙まで飛ぶ風車君'
  ],
  balanced: [
    'そこらへんの最強市民', '絶妙にクセ強い人', '謎のキメ顔チャレンジャー',
    'ちょっと変な万能戦士', '全力でふざける優等生', 'ノリだけで参戦した男',
    '奇跡のバランス芸人', 'うさんくさい救世主', '自称・町のヒーロー',
    'なんとなく強そうな人', '謎ポーズ量産マシーン', '今日も元気な珍獣系'
  ]
};
let lastAutoPoseName = '';

function generateFunnyPoseNameFromCutout() {
  const res = analyzePoseStats(cutoutCanvas);
  const s = res?.stats || { power: 68, weight: 68, speed: 67, spin: 67 };
  const vals = [
    { key: 'power', v: s.power },
    { key: 'weight', v: s.weight },
    { key: 'speed', v: s.speed },
    { key: 'spin', v: s.spin }
  ].sort((a, b) => b.v - a.v);
  const topKey = (vals[0].v - vals[1].v <= 4) ? 'balanced' : vals[0].key;
  const pool = FUNNY_POSE_NAME_POOLS[topKey] || FUNNY_POSE_NAME_POOLS.balanced;
  const candidates = pool.filter((n) => n !== lastAutoPoseName);
  const picked = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
  lastAutoPoseName = picked;
  return picked.slice(0, 12);
}

document.getElementById('btn-auto-pose-name')?.addEventListener('click', () => {
  if (!hasCutoutPhoto) {
    playSE('buzz', 0.72);
    showShareToast('先に①で全身ポーズ写真を登録してください！');
    return;
  }
  const picked = generateFunnyPoseNameFromCutout();
  const nameInput = document.getElementById('fighter-custom-name');
  if (nameInput) nameInput.value = picked;
  refreshLiveBorderAndStats();
  showShareToast(`ポーズから「${picked}」と命名しました！`);
});

document.getElementById('photo-input').addEventListener('change', (e) => processSelectedPhoto(e.target.files?.[0]));

let aiBusy = false;

document.getElementById('btn-ai-human').addEventListener('click', async () => {
  const status = document.getElementById('cutout-status');
  if (!originalPhotoCanvas) {
    status.textContent = '先に上の「写真ファイルを選択」または「全身を撮影」から写真を読み込んでください！';
    return;
  }
  if (aiBusy) return;
  aiBusy = true;
  try {
    pushUndoSnapshot();
    currentMaskObj = await segmentHumanFast(originalPhotoCanvas, (m) => { status.textContent = m; });
    const cut = renderConfidenceMaskToCanvas(originalPhotoCanvas, currentMaskObj, Number(document.getElementById('ai-mask-threshold').value), true);
    initialAICutCanvas = cut;
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(cut, 0, 0);
    setActiveCutoutEnginePill('human-ai');
    refreshLiveBorderAndStats();
    status.textContent = '人物特化AI＋エッジ吸着で切り抜きました！（スライダーで範囲も微調整できます）';
  } catch (err) {
    console.error(err);
    status.textContent = '人物AIの読み込みに失敗しました。超高精細AIをお試しください';
  } finally {
    aiBusy = false;
  }
});

document.getElementById('btn-ai-hd').addEventListener('click', async () => {
  const status = document.getElementById('cutout-status');
  if (!originalPhotoCanvas) {
    status.textContent = '先に上の「写真ファイルを選択」または「全身を撮影」から写真を読み込んでください！';
    return;
  }
  if (aiBusy) return;
  aiBusy = true;
  const hdBtn = document.getElementById('btn-ai-hd');
  const origLabel = hdBtn.textContent;
  hdBtn.textContent = '超高精細AI 処理中...';
  try {
    pushUndoSnapshot();
    const cut = await segmentHighDetailAI(originalPhotoCanvas, (m) => { status.textContent = m; });
    initialAICutCanvas = cut;
    cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.drawImage(cut, 0, 0);
    setActiveCutoutEnginePill('hd-ai');
    refreshLiveBorderAndStats();
    status.textContent = '超高精細AIで指先・足元まで切り抜き完了！';
  } catch (err) {
    console.error(err);
    status.textContent = '超高精細AIの処理に失敗しました。人物AI＋消しゴムで調整してください';
  } finally {
    hdBtn.textContent = origLabel;
    aiBusy = false;
  }
});


// ✨ VTuber透過PNGそのまま取り込み ＆ 🟩 GB・単色クロマキー一発透過
document.getElementById('btn-cut-passthrough').addEventListener('click', () => {
  const status = document.getElementById('cutout-status');
  if (!originalPhotoCanvas) {
    status.textContent = '先に画像ファイルを選択するかカメラで撮影してください！';
    return;
  }
  pushUndoSnapshot();
  const rawCopy = document.createElement('canvas');
  rawCopy.width = WORK_SIZE;
  rawCopy.height = WORK_SIZE;
  rawCopy.getContext('2d').drawImage(originalPhotoCanvas, 0, 0);
  initialAICutCanvas = rawCopy;
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(rawCopy, 0, 0);
  setActiveCutoutEnginePill('passthrough-png');
  refreshLiveBorderAndStats();
  status.textContent = '✨ AI切り抜きをスキップし、元画像の透過輪郭（VTuber立ち絵など）を100%そのまま反映しました！';
});

function applyCurrentChromaKey(recordUndo = false) {
  if (!originalPhotoCanvas) return;
  if (recordUndo) pushUndoSnapshot();
  const mode = document.getElementById('chroma-color-mode').value || 'auto';
  const tol = Number(document.getElementById('chroma-tolerance-slider').value) || 48;
  document.getElementById('chroma-tolerance-val').textContent = String(tol);
  const cut = applyChromaKeyCutout(originalPhotoCanvas, mode, tol);
  initialAICutCanvas = cut;
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(cut, 0, 0);
  setActiveCutoutEnginePill('chroma-key');
  scheduleLiveBorderAndStats(50);
}

document.getElementById('btn-cut-chroma').addEventListener('click', () => {
  const status = document.getElementById('cutout-status');
  if (!originalPhotoCanvas) {
    status.textContent = '先にグリーンバック画像やスクショを選択してください！';
    return;
  }
  applyCurrentChromaKey(true);
  status.textContent = '🟩 単色背景・グリーンバックを透過しました！（色モードと感度スライダーで微調整できます）';
});
document.getElementById('chroma-color-mode').addEventListener('change', () => applyCurrentChromaKey(false));
document.getElementById('chroma-tolerance-slider').addEventListener('input', () => applyCurrentChromaKey(false));

// 🙈 顔だけモザイク・目隠し（5スタイル切替 ＋ AI顔検出 ＋ スライダー）
document.querySelectorAll('.face-censor-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const nextMode = btn.dataset.cmode || 'none';
    const wasNone = faceCensorState.mode === 'none';
    faceCensorState.mode = nextMode;
    // ボタン切替・スライダー表示を0msで即時反映し、AI顔検出の初回ロード待ちでも無反応に見せない！
    syncFaceCensorUI();
    if (nextMode !== 'none' && (wasNone || !faceCensorState.autoDetected)) {
      await runAutoFaceDetectOnCurrentImage(false);
    }
  });
});

document.getElementById('btn-detect-face-ai').addEventListener('click', async () => {
  if (faceCensorState.mode === 'none') {
    faceCensorState.mode = 'mosaic';
    syncFaceCensorUI();
  }
  await runAutoFaceDetectOnCurrentImage(true);
});

document.getElementById('face-censor-size').addEventListener('input', (e) => {
  faceCensorState.r = Number(e.target.value);
  syncFaceCensorUI();
});
document.getElementById('face-censor-block').addEventListener('input', (e) => {
  faceCensorState.blockSize = Number(e.target.value);
  syncFaceCensorUI();
});
document.getElementById('face-censor-angle').addEventListener('input', (e) => {
  faceCensorState.angleDeg = Number(e.target.value);
  syncFaceCensorUI();
});

document.getElementById('ai-mask-threshold').addEventListener('input', (e) => {
  if (!originalPhotoCanvas || !currentMaskObj) return;
  const cut = renderConfidenceMaskToCanvas(originalPhotoCanvas, currentMaskObj, Number(e.target.value));
  initialAICutCanvas = cut;
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(cut, 0, 0);
  scheduleLiveBorderAndStats(80);
});

function getBrushSize() {
  return Number(document.getElementById('eraser-size').value) * 1.35;
}

document.getElementById('eraser-size').addEventListener('input', (e) => {
  document.getElementById('eraser-size-val').textContent = e.target.value;
  renderBrushCursorOverlay();
});

function syncBrushModePills() {
  document.getElementById('btn-mode-erase')?.classList.toggle('active-tool', brushMode === 'erase');
  document.getElementById('btn-mode-restore')?.classList.toggle('active-tool', brushMode === 'restore');
  document.getElementById('btn-mode-mosaic')?.classList.toggle('active-tool', brushMode === 'mosaic');
  renderBrushCursorOverlay();
}

document.getElementById('btn-mode-erase').addEventListener('click', () => {
  brushMode = 'erase';
  syncBrushModePills();
});

document.getElementById('btn-mode-restore').addEventListener('click', () => {
  if (!originalPhotoCanvas) {
    alert('写真を選択すると、元の写真から消した部分を復元できます。');
    return;
  }
  brushMode = 'restore';
  syncBrushModePills();
});

document.getElementById('btn-mode-mosaic').addEventListener('click', () => {
  brushMode = 'mosaic';
  syncBrushModePills();
  showShareToast('🟦 モザイク筆モード：隠したい顔や名札の上をなぞると部分モザイクになります！');
});

document.querySelectorAll('.shape-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.shape-btn').forEach((b) => b.classList.remove('active-tool'));
    btn.classList.add('active-tool');
    brushShape = btn.dataset.shape;
    document.getElementById('bar-angle-row').classList.toggle('hidden', brushShape !== 'bar');
    renderBrushCursorOverlay();
  });
});

document.querySelectorAll('.angle-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.angle-btn').forEach((b) => b.classList.remove('active-tool'));
    btn.classList.add('active-tool');
    barAngleDeg = Number(btn.dataset.angle);
    renderBrushCursorOverlay();
  });
});

function traceBrushPath(ctx, x, y, shape, size, angleDeg) {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, size, 0, Math.PI * 2);
  } else if (shape === 'square') {
    ctx.rect(x - size, y - size, size * 2, size * 2);
  } else {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((angleDeg * Math.PI) / 180);
    const len = size * 3.4;
    const thick = Math.max(12, size * 0.44);
    ctx.rect(-len / 2, -thick / 2, len, thick);
    ctx.restore();
  }
}

function stampBrushAt(x, y) {
  const size = getBrushSize();
  if (brushMode === 'erase') {
    const eraseStrokeOn = (ctx, pad = 0) => {
      if (!ctx) return;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      if (brushShape === 'bar') {
        ctx.translate(x, y);
        ctx.rotate((barAngleDeg * Math.PI) / 180);
        const len = size * 3.4 + pad * 2;
        const thick = Math.max(12, size * 0.44) + pad * 2;
        ctx.fillRect(-len / 2, -thick / 2, len, thick);
      } else if (brushShape === 'square') {
        const s = size + pad;
        ctx.fillRect(x - s, y - s, s * 2, s * 2);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, size + pad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };
    // 本体の切り抜きレイヤー＋背面の白フチプレビューレイヤーを同時にリアルタイム消去！
    // （背面レイヤーが残って「どこまで消したか見えない」現象を完全解消。離した時に新輪郭へ白フチ再生成）
    eraseStrokeOn(cutoutCtx, 0);
    eraseStrokeOn(borderBackdropCanvas?.getContext('2d'), 4);
  } else if (brushMode === 'restore' && originalPhotoCanvas) {
    cutoutCtx.save();
    if (brushShape === 'bar') {
      cutoutCtx.beginPath();
      const rad = (barAngleDeg * Math.PI) / 180;
      const ca = Math.cos(rad), sa = Math.sin(rad);
      const hw = (size * 3.4) / 2, hh = Math.max(12, size * 0.44) / 2;
      const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([px, py]) => [
        x + px * ca - py * sa,
        y + px * sa + py * ca
      ]);
      cutoutCtx.moveTo(corners[0][0], corners[0][1]);
      corners.slice(1).forEach(([cx, cy]) => cutoutCtx.lineTo(cx, cy));
      cutoutCtx.closePath();
    } else {
      traceBrushPath(cutoutCtx, x, y, brushShape, size, barAngleDeg);
    }
    cutoutCtx.clip();
    cutoutCtx.drawImage(originalPhotoCanvas, 0, 0, WORK_SIZE, WORK_SIZE);
    cutoutCtx.restore();
  } else if (brushMode === 'mosaic') {
    stampMosaicBrushOnCanvas(cutoutCanvas, x, y, size, faceCensorState.blockSize || 22);
  }
}

function renderBrushCursorOverlay() {
  overlayCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);

  // 顔隠しタブ表示中のみ、ドラッグ移動用の黄色ガイド枠を表示！（切抜タブでブラシ操作を邪魔しない）
  if (currentEditorTab === 'face' && faceCensorState.mode && faceCensorState.mode !== 'none') {
    overlayCtx.save();
    overlayCtx.strokeStyle = '#ffe047';
    overlayCtx.lineWidth = 5;
    overlayCtx.setLineDash([14, 10]);
    overlayCtx.beginPath();
    overlayCtx.arc(faceCensorState.x, faceCensorState.y, faceCensorState.r + 4, 0, Math.PI * 2);
    overlayCtx.stroke();
    overlayCtx.setLineDash([]);
    const badgeX = Math.max(76, Math.min(WORK_SIZE - 76, faceCensorState.x));
    const badgeY = Math.max(24, faceCensorState.y - faceCensorState.r - 22);
    overlayCtx.fillStyle = '#1c103b';
    overlayCtx.strokeStyle = '#ffe047';
    overlayCtx.lineWidth = 3;
    overlayCtx.beginPath();
    overlayCtx.roundRect(badgeX - 66, badgeY - 13, 132, 26, 13);
    overlayCtx.fill();
    overlayCtx.stroke();
    overlayCtx.font = 'bold 14px "M PLUS Rounded 1c", sans-serif';
    overlayCtx.fillStyle = '#ffe047';
    overlayCtx.textAlign = 'center';
    overlayCtx.textBaseline = 'middle';
    overlayCtx.fillText('ドラッグで移動', badgeX, badgeY + 0.5);
    overlayCtx.restore();
  }

  // 切抜・ブラシタブ以外ではブラシカーソルを出さない（誤って消してしまう混乱を完全防止！）
  if (currentEditorTab !== 'cut' || !hoverPt.visible || draggingFaceCensor) return;
  const size = getBrushSize();
  const { x, y } = hoverPt;
  const isErase = brushMode === 'erase';

  overlayCtx.save();
  if (brushShape === 'bar') {
    overlayCtx.translate(x, y);
    overlayCtx.rotate((barAngleDeg * Math.PI) / 180);
    const len = size * 3.4;
    const thick = Math.max(12, size * 0.44);
    overlayCtx.fillStyle = isErase ? 'rgba(255, 46, 99, 0.28)' : 'rgba(34, 238, 136, 0.28)';
    overlayCtx.fillRect(-len / 2, -thick / 2, len, thick);
    overlayCtx.lineWidth = 7;
    overlayCtx.strokeStyle = '#160d2e';
    overlayCtx.strokeRect(-len / 2, -thick / 2, len, thick);
    overlayCtx.lineWidth = 3.5;
    overlayCtx.strokeStyle = isErase ? '#ffccd9' : '#b8ffda';
    overlayCtx.strokeRect(-len / 2, -thick / 2, len, thick);
  } else {
    traceBrushPath(overlayCtx, x, y, brushShape, size, 0);
    overlayCtx.fillStyle = isErase ? 'rgba(255, 46, 99, 0.28)' : 'rgba(34, 238, 136, 0.28)';
    overlayCtx.fill();
    overlayCtx.lineWidth = 7;
    overlayCtx.strokeStyle = '#160d2e';
    overlayCtx.stroke();
    overlayCtx.lineWidth = 3.5;
    overlayCtx.strokeStyle = isErase ? '#ffffff' : '#b8ffda';
    overlayCtx.stroke();
  }
  overlayCtx.restore();

  overlayCtx.fillStyle = '#ffe047';
  overlayCtx.beginPath();
  overlayCtx.arc(x, y, 4, 0, Math.PI * 2);
  overlayCtx.fill();
}

function getCutoutCoords(e) {
  const rect = cutoutCanvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: ((cx - rect.left) / rect.width) * WORK_SIZE,
    y: ((cy - rect.top) / rect.height) * WORK_SIZE
  };
}

function isInsideFaceCensorHandle(pt) {
  if (currentEditorTab !== 'face') return false;
  if (!faceCensorState.mode || faceCensorState.mode === 'none') return false;
  return Math.hypot(pt.x - faceCensorState.x, pt.y - faceCensorState.y) <= faceCensorState.r + 18;
}

function beginFaceCensorDrag(pt) {
  draggingFaceCensor = true;
  if (isInsideFaceCensorHandle(pt)) {
    // 枠内を掴んだ時は現在位置からのオフセットを保持して滑らかに移動（ワープ防止！）
    faceDragOffsetX = faceCensorState.x - pt.x;
    faceDragOffsetY = faceCensorState.y - pt.y;
  } else {
    // 顔隠しタブで枠外をタップした時はそこへスムーズに中心移動（誤って消しゴムで削らない！）
    faceDragOffsetX = 0;
    faceDragOffsetY = 0;
    faceCensorState.x = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(pt.x)));
    faceCensorState.y = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(pt.y)));
    renderLiveFaceCensorLayer();
  }
  renderBrushCursorOverlay();
}

function handlePointerMoveOnCutout(e) {
  const pt = getCutoutCoords(e);
  hoverPt = { x: pt.x, y: pt.y, visible: true };
  if (draggingFaceCensor) {
    faceCensorState.x = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(pt.x + faceDragOffsetX)));
    faceCensorState.y = Math.max(30, Math.min(WORK_SIZE - 30, Math.round(pt.y + faceDragOffsetY)));
    renderLiveFaceCensorLayer();
    renderBrushCursorOverlay();
    return;
  }
  if (isDrawing && lastPt) {
    const dist = Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y);
    const stepSize = Math.max(6, getBrushSize() * 0.25);
    const steps = Math.max(1, Math.ceil(dist / stepSize));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      stampBrushAt(lastPt.x + (pt.x - lastPt.x) * t, lastPt.y + (pt.y - lastPt.y) * t);
    }
    lastPt = pt;
    if (faceCensorState.mode !== 'none') renderLiveFaceCensorLayer();
  }
  renderBrushCursorOverlay();
}

cutoutCanvas.addEventListener('mousedown', (e) => {
  if (editorPanMode || spaceKeyPanHeld || e.button === 1 || e.button === 2) {
    isPanningEditor = true;
    panStartClientX = e.clientX;
    panStartClientY = e.clientY;
    panStartX = editorPanX;
    panStartY = editorPanY;
    applyEditorZoomTransform();
    return;
  }
  const pt = getCutoutCoords(e);
  // 顔隠しタブ中は消しゴムで誤削除せず、ドラッグで顔隠しを配置・移動する！
  if (currentEditorTab === 'face') {
    if (faceCensorState.mode && faceCensorState.mode !== 'none') {
      beginFaceCensorDrag(pt);
    }
    return;
  }
  // サイズ・回転タブ中もキャンバス誤タップで消えないよう保護
  if (currentEditorTab !== 'cut') return;
  pushUndoSnapshot();
  isDrawing = true;
  lastPt = pt;
  hoverPt = { x: pt.x, y: pt.y, visible: true };
  stampBrushAt(pt.x, pt.y);
  if (faceCensorState.mode !== 'none') renderLiveFaceCensorLayer();
  renderBrushCursorOverlay();
});
cutoutCanvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (!document.getElementById('screen-photo-editor')?.classList.contains('active')) return;
  if (isPanningEditor) {
    editorPanX = panStartX + (e.clientX - panStartClientX);
    editorPanY = panStartY + (e.clientY - panStartClientY);
    applyEditorZoomTransform();
    return;
  }
  const rect = cutoutCanvas.getBoundingClientRect();
  const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (inside || isDrawing || draggingFaceCensor) {
    handlePointerMoveOnCutout(e);
  } else if (hoverPt.visible) {
    hoverPt.visible = false;
    renderBrushCursorOverlay();
  }
});
window.addEventListener('mouseup', () => {
  if (isPanningEditor) {
    isPanningEditor = false;
    applyEditorZoomTransform();
    return;
  }
  if (draggingFaceCensor) {
    draggingFaceCensor = false;
    renderBrushCursorOverlay();
    return;
  }
  if (isDrawing) {
    isDrawing = false;
    lastPt = null;
    refreshLiveBorderAndStats();
  }
});

cutoutCanvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  if (e.touches.length >= 2) {
    isDrawing = false;
    draggingFaceCensor = false;
    isPanningEditor = false;
    const t0 = e.touches[0], t1 = e.touches[1];
    pinchStartDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    pinchStartZoom = editorZoom;
    pinchMidX = (t0.clientX + t1.clientX) * 0.5;
    pinchMidY = (t0.clientY + t1.clientY) * 0.5;
    pinchStartPanX = editorPanX;
    pinchStartPanY = editorPanY;
    return;
  }
  if (editorPanMode) {
    isPanningEditor = true;
    panStartClientX = e.touches[0].clientX;
    panStartClientY = e.touches[0].clientY;
    panStartX = editorPanX;
    panStartY = editorPanY;
    return;
  }
  const pt = getCutoutCoords(e);
  if (currentEditorTab === 'face') {
    if (faceCensorState.mode && faceCensorState.mode !== 'none') {
      beginFaceCensorDrag(pt);
    }
    return;
  }
  if (currentEditorTab !== 'cut') return;
  pushUndoSnapshot();
  isDrawing = true;
  lastPt = pt;
  hoverPt = { x: pt.x, y: pt.y, visible: true };
  stampBrushAt(pt.x, pt.y);
  if (faceCensorState.mode !== 'none') renderLiveFaceCensorLayer();
  renderBrushCursorOverlay();
}, { passive: false });
cutoutCanvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  if (e.touches.length >= 2 && pinchStartDist > 0) {
    const t0 = e.touches[0], t1 = e.touches[1];
    const curDist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    editorZoom = Math.max(1.0, Math.min(4.0, pinchStartZoom * (curDist / pinchStartDist)));
    const curMidX = (t0.clientX + t1.clientX) * 0.5;
    const curMidY = (t0.clientY + t1.clientY) * 0.5;
    editorPanX = pinchStartPanX + (curMidX - pinchMidX);
    editorPanY = pinchStartPanY + (curMidY - pinchMidY);
    applyEditorZoomTransform();
    return;
  }
  if (isPanningEditor && e.touches.length === 1) {
    editorPanX = panStartX + (e.touches[0].clientX - panStartClientX);
    editorPanY = panStartY + (e.touches[0].clientY - panStartClientY);
    applyEditorZoomTransform();
    return;
  }
  handlePointerMoveOnCutout(e);
}, { passive: false });
window.addEventListener('touchend', (e) => {
  if (e.touches && e.touches.length < 2) {
    pinchStartDist = 0;
  }
  if (isPanningEditor) {
    isPanningEditor = false;
    return;
  }
  if (draggingFaceCensor) {
    draggingFaceCensor = false;
    renderBrushCursorOverlay();
    return;
  }
  if (isDrawing) {
    isDrawing = false;
    lastPt = null;
    refreshLiveBorderAndStats();
  }
});

document.getElementById('cutout-viewport')?.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.shiftKey && brushShape === 'bar') {
    barAngleDeg = (barAngleDeg + (e.deltaY > 0 ? 15 : -15) + 360) % 360;
    renderBrushCursorOverlay();
    return;
  }
  const delta = e.deltaY < 0 ? 0.25 : -0.25;
  editorZoom = Math.max(1.0, Math.min(4.0, +(editorZoom + delta).toFixed(2)));
  applyEditorZoomTransform();
}, { passive: false });

document.getElementById('btn-undo-cutout').addEventListener('click', () => {
  const prev = undoStack.pop();
  if (!prev) return;
  const curSnap = document.createElement('canvas');
  curSnap.width = WORK_SIZE; curSnap.height = WORK_SIZE;
  curSnap.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  redoStack.push(curSnap);
  if (redoStack.length > 20) redoStack.shift();
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(prev, 0, 0);
  updateUndoRedoButtons();
  refreshLiveBorderAndStats();
});

document.getElementById('btn-redo-cutout')?.addEventListener('click', () => {
  const next = redoStack.pop();
  if (!next) return;
  const curSnap = document.createElement('canvas');
  curSnap.width = WORK_SIZE; curSnap.height = WORK_SIZE;
  curSnap.getContext('2d').drawImage(cutoutCanvas, 0, 0);
  undoStack.push(curSnap);
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  cutoutCtx.drawImage(next, 0, 0);
  updateUndoRedoButtons();
  refreshLiveBorderAndStats();
});

document.getElementById('btn-reset-cutout').addEventListener('click', () => {
  pushUndoSnapshot();
  cutoutCtx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  if (initialAICutCanvas) {
    cutoutCtx.drawImage(initialAICutCanvas, 0, 0);
  } else {
    const baseSrc = getFighterCleanDrawable(getP1Fighter());
    cutoutCtx.drawImage(baseSrc, 0, 0, WORK_SIZE, WORK_SIZE);
  }
  refreshLiveBorderAndStats();
});

async function applyCutoutHurtFaceFile(file) {
  if (!file) return;
  syncHurtFaceUI('抽出中...', null);
  try {
    const { faceCanvas, faceOrigCanvas, faceDataUrl, detectedBy } = await extractHurtFaceFromFile(file, 256);
    if (hurtFaceOnlySource) { hurtFaceOnlySource.width = 0; hurtFaceOnlySource.height = 0; }
    if (hurtFaceOrigSource) { hurtFaceOrigSource.width = 0; hurtFaceOrigSource.height = 0; }
    hurtFaceOnlySource = faceCanvas;
    hurtFaceOrigSource = faceOrigCanvas || null;
    hurtCutoutSource = null;
    const aiOk = typeof detectedBy === 'string' && detectedBy.startsWith('ai-');
    syncHurtFaceUI(aiOk ? '顔抽出OK!' : 'セット済', faceDataUrl);
    playSE('confirm', 0.72);
    showShareToast(aiOk
      ? '髪の毛ごと首から上の変顔をAI自動切り取りしました！（「詳細編集」で微調整もOK）'
      : '変顔写真をセットしました！（「詳細編集」で微調整もOK）');
  } catch (_) {
    syncHurtFaceUI(hurtFaceOnlySource || hurtCutoutSource ? '登録済' : '未登録（自動）', null);
    playSE('buzz', 0.85);
    showShareToast('変顔写真の読み込みに失敗しました。顔がはっきり写った写真でお試しください！');
  }
}

document.getElementById('hurt-photo-input').addEventListener('change', (e) => {
  const inputEl = e.target;
  const file = inputEl.files?.[0];
  inputEl.value = '';
  if (!file) return;
  openHurtChoiceModal(file, 'cutout');
});
document.getElementById('hurt-camera-input')?.addEventListener('change', (e) => {
  const inputEl = e.target;
  const file = inputEl.files?.[0];
  const purpose = inputEl.dataset.purpose || 'hurt-cutout';
  inputEl.value = '';
  if (!file) return;
  openHurtChoiceModal(file, purpose === 'hurt-deck' ? 'deck' : 'cutout');
});
document.getElementById('btn-edit-hurt-face-cutout')?.addEventListener('click', () => {
  openCutoutHurtFaceInPhotoEditor();
});
document.getElementById('cutout-hurt-preview-box')?.addEventListener('click', () => {
  if (!hurtFaceOnlySource && !hurtCutoutSource) return;
  openCutoutHurtFaceInPhotoEditor();
});
document.getElementById('btn-clear-hurt-face')?.addEventListener('click', () => {
  if (hurtFaceOnlySource) { hurtFaceOnlySource.width = 0; hurtFaceOnlySource.height = 0; }
  if (hurtFaceOrigSource) { hurtFaceOrigSource.width = 0; hurtFaceOrigSource.height = 0; }
  hurtFaceOnlySource = null;
  hurtFaceOrigSource = null;
  hurtCutoutSource = null;
  const inp = document.getElementById('hurt-photo-input');
  if (inp) inp.value = '';
  syncHurtFaceUI('未登録（自動）', null);
});

async function saveCutoutFighterToDeck(forceAsNew = false) {
  if (!editingFighterId && !hasCutoutPhoto) {
    showShareToast('先に「全身を撮影」または「写真ファイルを選択」から写真を取り込んでください！');
    setCutoutMobileTab('capture');
    return;
  }
  if (!document.getElementById('chk-consent').checked) {
    alert('肖像権・著作権トラブル防止のため、確認チェックを入れてください。');
    return;
  }
  // プライバシー完全保護：顔モザイク・目隠し設定時は画像ピクセルへ直接焼き込んでから保存・P2P送信！
  const hasFaceCensor = faceCensorState.mode && faceCensorState.mode !== 'none';
  const finalSourceCanvas = hasFaceCensor
    ? bakeFaceCensorToNewCanvas(cutoutCanvas, faceCensorState)
    : cutoutCanvas;

  // 全身キャラの顔座標(faceBox)を高精度検出し、GAME 05変装小物や後から変顔登録へ常時活用！
  let detectedFaceForSave = null;
  if (faceCensorState?.x && faceCensorState?.y && faceCensorState?.r && (faceCensorState.autoDetected || hasFaceCensor)) {
    detectedFaceForSave = { x: faceCensorState.x, y: faceCensorState.y, r: faceCensorState.r };
  } else {
    try {
      detectedFaceForSave = await detectFaceRegionSmart(originalPhotoCanvas || cutoutCanvas, cutoutCanvas);
    } catch (_) {
      detectedFaceForSave = null;
    }
  }

  let finalHurtSource = null;
  if (hurtFaceOnlySource) {
    // v14.9 顔だけ変顔仕様：元の全身ボディ(cutoutCanvas)の顔位置だけに変顔パーツを合成！
    const bodyFaceDet = detectedFaceForSave || await detectFaceRegionSmart(originalPhotoCanvas || cutoutCanvas, cutoutCanvas);
    const composedHurt = composeBodyWithHurtFace(cutoutCanvas, hurtFaceOnlySource, bodyFaceDet);
    if (hasFaceCensor) {
      finalHurtSource = bakeFaceCensorToNewCanvas(composedHurt, {
        ...faceCensorState,
        x: bodyFaceDet.x,
        y: bodyFaceDet.y,
        r: bodyFaceDet.r
      });
      composedHurt.width = 0; composedHurt.height = 0;
    } else {
      finalHurtSource = composedHurt;
    }
  } else if (hurtCutoutSource) {
    finalHurtSource = hurtCutoutSource;
    if (hasFaceCensor) {
      const hurtDet = await detectFaceRegionSmart(hurtCutoutSource, hurtCutoutSource);
      finalHurtSource = bakeFaceCensorToNewCanvas(hurtCutoutSource, {
        ...faceCensorState,
        x: hurtDet.x,
        y: hurtDet.y,
        r: hurtDet.r
      });
    }
  }

  const existingIdx = (!forceAsNew && editingFighterId)
    ? deck.findIndex((f) => f.id === editingFighterId)
    : -1;
  const existingTarget = existingIdx >= 0 ? deck[existingIdx] : null;

  const created = buildStickerAndStats(finalSourceCanvas, {
    id: existingTarget ? existingTarget.id : undefined,
    hurtSourceCanvas: finalHurtSource,
    customTitle: document.getElementById('fighter-custom-name').value,
    allowShare: document.getElementById('chk-allow-share').checked,
    borderOpts: currentEditorBorderOpts(),
    quips: existingTarget?.quips || undefined,
    faceBox: detectedFaceForSave || existingTarget?.faceBox || null,
    censorMeta: hasFaceCensor ? {
      mode: faceCensorState.mode,
      x: faceCensorState.x,
      y: faceCensorState.y,
      r: faceCensorState.r,
      blockSize: faceCensorState.blockSize,
      angleDeg: faceCensorState.angleDeg,
      emoji: faceCensorState.emoji
    } : null
  });
  if (existingTarget?.starterPhotoVersion) {
    created.starterPhotoVersion = existingTarget.starterPhotoVersion;
  }
  if (existingTarget?.actionDataUrls && Object.keys(existingTarget.actionDataUrls).length > 0) {
    created.actionDataUrls = { ...existingTarget.actionDataUrls };
    created.actionImgs = { ...(existingTarget.actionImgs || {}) };
  }
  if (finalSourceCanvas !== cutoutCanvas) {
    finalSourceCanvas.width = 0; finalSourceCanvas.height = 0;
  }
  if (finalHurtSource && finalHurtSource !== hurtCutoutSource) {
    finalHurtSource.width = 0; finalHurtSource.height = 0;
  }

  const finishCutoutSaveFlow = () => {
    trackAnalyticsEvent('cutout_save', {
      is_new: existingIdx < 0,
      has_hurt_face: Boolean(finalHurtSource),
      has_censor: Boolean(hasFaceCensor),
      fighter_type: String(created.spType || created.type || 'balance').toLowerCase(),
      lang: getLang()
    });
    if (p2p.isOnline()) p2p.sendFighter(getP1Fighter(), userNames.p1, getEquippedTitleId());
    const cutoutTitleRes = evaluateAndUnlockTitles({ type: 'cutout_save' });
    notifyNewTitles(cutoutTitleRes.newlyUnlocked);
    updateLobbyCounts();
    showScreen(returnScreenFromCutout);
    if (returnScreenFromCutout === 'screen-game-prep') renderGamePrepScreen();
    if (returnScreenFromCutout === 'screen-deck') renderFullDeckScreen();
  };

  if (existingIdx >= 0) {
    deck[existingIdx] = created;
    p1Idx = existingIdx;
    detailIdx = existingIdx;
    await saveDeck(deck);
    showShareToast(`「${created.title}」の変更を上書き保存しました！`);
    finishCutoutSaveFlow();
  } else if (deck.length >= MAX_DECK_SIZE) {
    openDeckReplaceModal({
      incomingFighters: [created],
      onResolved: ({ replacedNames }) => {
        const oldName = replacedNames[0] || t('選択キャラ', 'selected fighter');
        showShareToast(t(`「${oldName}」と入れ替えて「${created.title}」を登録しました！`, `Replaced "${oldName}" with "${created.title}"!`));
        finishCutoutSaveFlow();
      }
    });
  } else {
    deck.unshift(created);
    p1Idx = 0;
    detailIdx = 0;
    await saveDeck(deck);
    showShareToast(`「${created.title}」をマイキャラデッキに登録しました！`);
    finishCutoutSaveFlow();
  }
}

document.getElementById('btn-save-fighter').addEventListener('click', () => saveCutoutFighterToDeck(false));
document.getElementById('btn-save-fighter-as-new')?.addEventListener('click', () => saveCutoutFighterToDeck(true));

// =========================================================
// ワンボタン友達招待 ＆ ルーム自動作成・共有コントローラ
// =========================================================
let shareModalMode = 'room'; // 'room' | 'game'
let shareModalLockMode = null; // null (両方切替可) | 'game' (ゲーム紹介専用) | 'room' (対戦ルーム招待専用)
let shareGameHint = null;

function ensureActiveHostRoom() {
  if (playMode !== 'multi') {
    playMode = 'multi';
    document.getElementById('tab-single').classList.remove('active');
    document.getElementById('tab-multi').classList.add('active');
    document.getElementById('multi-subbar').classList.remove('hidden');
  }
  if (!p2p.roomCode) {
    p2p.createRoom(getP1Fighter(), userNames.p1);
    trackAnalyticsEvent('online_room_action', { action: 'create', lang: getLang() });
  }
  syncOnlineShareLabels();
  return p2p.roomCode;
}

function getActiveSharePayload() {
  const lang = getLang();
  if (shareModalMode === 'room') {
    const code = ensureActiveHostRoom();
    const url = buildInviteUrl(code, shareGameHint, lang);
    const rawGame = shareGameHint && GAME_INFO[shareGameHint] ? GAME_INFO[shareGameHint].title : '';
    const gameLabel = rawGame ? (isEn() ? ` (${translateDynamicText(rawGame)})` : `（${rawGame}）`) : '';
    return {
      url,
      code,
      title: isEn()
        ? `HUMAN TOYBOX Room Invite [${code}]`
        : `HUMAN TOYBOX 対戦ルーム招待【${code}】`,
      message: isEn()
        ? `Play HUMAN TOYBOX — Cutout Photo Physics Party!${gameLabel} Tap the link to auto-join Room [${code}]!`
        : `『HUMAN TOYBOX』でオンライン対戦しよう！${gameLabel}下のリンクを開くだけでルーム【${code}】に自動合流できるよ！`
    };
  }
  const url = buildInviteUrl(null, null, lang);
  return {
    url,
    code: null,
    title: isEn()
      ? 'HUMAN TOYBOX — Cutout Photo Physics Party!'
      : '実写ポーズ切り抜きパーティ大乱闘『HUMAN TOYBOX』',
    message: isEn()
      ? 'Turn any full-body photo into a chaotic physics fighter! Play HUMAN TOYBOX — Cutout Photo Physics Party! Free in your browser!'
      : 'スマホで撮ったポーズ写真がそのまま物理バトル！『HUMAN TOYBOX（ヒューマントイボックス）』をインストール不要で今すぐ遊ぼう！'
  };
}

function renderShareModalContent() {
  const payload = getActiveSharePayload();
  const tabsWrap = document.getElementById('share-type-tabs');
  if (tabsWrap) {
    tabsWrap.classList.toggle('hidden', Boolean(shareModalLockMode));
  }
  document.getElementById('tab-share-room').classList.toggle('active', shareModalMode === 'room');
  document.getElementById('tab-share-game').classList.toggle('active', shareModalMode === 'game');

  const badgeRow = document.getElementById('share-room-badge-row');
  badgeRow.classList.toggle('hidden', shareModalMode !== 'room');
  if (payload.code) {
    document.getElementById('share-modal-room-code').textContent = payload.code;
  }

  document.getElementById('share-modal-title').textContent =
    shareModalMode === 'room'
      ? t('対戦ルーム招待（0秒自動合流）', 'Battle Room Invite (Auto-Join)')
      : t('このゲームを友達にシェア！', 'Share HUMAN TOYBOX!');

  const ogpImg = document.querySelector('#share-modal .share-ogp-preview img');
  if (ogpImg) {
    const wantSrc = isEn() ? '/ogp_en.jpg?v=2' : '/ogp.jpg?v=30';
    if (!ogpImg.getAttribute('src')?.includes(wantSrc)) ogpImg.setAttribute('src', wantSrc);
  }

  document.getElementById('share-modal-url-input').value = payload.url;
  drawQrToCanvas(document.getElementById('share-qr-canvas'), payload.url);
  return payload;
}

async function openOneClickShare({ mode = 'room', lockMode = null, gameHint = null, tryNative = true } = {}) {
  shareModalMode = mode;
  shareModalLockMode = lockMode;
  shareGameHint = gameHint;
  const payload = renderShareModalContent();
  const shareModal = document.getElementById('share-modal');
  shareModal.classList.remove('hidden');
  resetModalScroll(shareModal);

  const copied = await copyTextToClipboard(payload.url);
  if (copied) {
    showShareToast(
      mode === 'room'
        ? t(`ルーム【${payload.code}】の招待URLを自動コピーしました！`, `Copied Room [${payload.code}] invite link!`)
        : t('ゲームの招待URLを自動コピーしました！', 'Copied game share link!')
    );
  }

  if (tryNative && isMobileSharePreferred()) {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.message,
        url: payload.url
      });
    } catch (_) {
      // User closed native share sheet; modal & clipboard copy are already ready!
    }
  }
}

async function invokeNativeShareFromButton(payload) {
  await copyTextToClipboard(payload.url);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.message,
        url: payload.url
      });
      return;
    } catch (_) {}
  }
  showShareToast('招待URLをコピーしました！LINEやDiscordに貼り付けて送れます');
}

// 各画面のワンボタン招待トリガー（ゲーム紹介シェア vs 対戦ルーム招待を明確に分離！）
document.getElementById('btn-title-room-share')?.addEventListener('click', () => {
  if (ONLINE_COMING_SOON) {
    showOnlineComingSoonToast();
    return;
  }
  ensureBGM();
  updateLobbyCounts();
  showScreen('screen-lobby');
  openOneClickShare({ mode: 'room', lockMode: null, gameHint: null, tryNative: true });
});
document.getElementById('btn-lobby-invite')?.addEventListener('click', () => {
  // ロビー右上「ゲームをシェア」：即OS共有シートは出さず、ポップアップを開いてユーザー自身が方法を選択！
  openOneClickShare({ mode: 'game', lockMode: 'game', gameHint: null, tryNative: false });
});
document.getElementById('btn-lobby-oneclick-room')?.addEventListener('click', () => {
  if (ONLINE_COMING_SOON) {
    showOnlineComingSoonToast();
    return;
  }
  requireTermsConsent(() => {
    // マルチプレイ内は「4桁対戦ルーム自動作成＆0秒合流招待専用」
    openOneClickShare({ mode: 'room', lockMode: 'room', gameHint: null, tryNative: true });
  });
});
document.getElementById('btn-prep-quick-invite')?.addEventListener('click', () => {
  if (ONLINE_COMING_SOON) {
    showOnlineComingSoonToast();
    return;
  }
  requireTermsConsent(() => {
    openOneClickShare({ mode: 'room', lockMode: 'room', gameHint: selectedGame, tryNative: true });
    renderGamePrepScreen();
  });
});

// モーダル内ボタン操作
document.getElementById('btn-close-share-modal').addEventListener('click', () => {
  document.getElementById('share-modal').classList.add('hidden');
});
document.getElementById('share-modal').addEventListener('click', (e) => {
  if (e.target.id === 'share-modal') {
    document.getElementById('share-modal').classList.add('hidden');
  }
});
document.getElementById('tab-share-room').addEventListener('click', () => {
  requireTermsConsent(async () => {
    shareModalMode = 'room';
    const payload = renderShareModalContent();
    await copyTextToClipboard(payload.url);
    showShareToast(`ルーム【${payload.code}】招待URLに切り替え＆コピーしました！`);
  });
});
document.getElementById('tab-share-game').addEventListener('click', async () => {
  shareModalMode = 'game';
  const payload = renderShareModalContent();
  await copyTextToClipboard(payload.url);
  showShareToast('ゲームURLに切り替え＆コピーしました！');
});
document.getElementById('btn-modal-native-share').addEventListener('click', () => {
  trackAnalyticsEvent('result_share', { action: `modal_native_${shareModalMode}`, game: shareGameHint || selectedGame, lang: getLang() });
  invokeNativeShareFromButton(getActiveSharePayload());
});
document.getElementById('btn-modal-line-share').addEventListener('click', () => {
  const payload = getActiveSharePayload();
  trackAnalyticsEvent('result_share', { action: `modal_line_${shareModalMode}`, game: shareGameHint || selectedGame, lang: getLang() });
  window.open(buildLineShareUrl(payload.message, payload.url), '_blank', 'noopener');
});
document.getElementById('btn-modal-discord-copy').addEventListener('click', async () => {
  const payload = getActiveSharePayload();
  trackAnalyticsEvent('result_share', { action: `modal_discord_${shareModalMode}`, game: shareGameHint || selectedGame, lang: getLang() });
  await copyTextToClipboard(buildDiscordCopyBlock(payload.message, payload.url));
  showShareToast('Discord用の招待文＋カード対応URLをコピーしました！そのまま貼り付けられます');
});
document.getElementById('btn-modal-x-share').addEventListener('click', () => {
  const payload = getActiveSharePayload();
  trackAnalyticsEvent('result_share', { action: `modal_x_${shareModalMode}`, game: shareGameHint || selectedGame, lang: getLang() });
  window.open(buildXShareUrl(payload.message, payload.url, getLang()), '_blank', 'noopener');
});
document.getElementById('btn-modal-copy-url').addEventListener('click', async () => {
  const payload = getActiveSharePayload();
  await copyTextToClipboard(payload.url);
  showShareToast('招待URLをコピーしました！');
});

// =========================================================
// オンラインルーム画面イベント
// =========================================================
document.getElementById('btn-open-online-modal').addEventListener('click', () => {
  requireTermsConsent(() => {
    returnScreenFromOnline = 'screen-lobby';
    syncOnlineShareLabels();
    updateToyboxWaitingRoomUI();
    syncSafeModeUI();
    showScreen('screen-online');
  });
});
document.getElementById('btn-close-online').addEventListener('click', () => {
  showScreen(returnScreenFromOnline);
  if (returnScreenFromOnline === 'screen-game-prep') renderGamePrepScreen();
});
document.getElementById('btn-create-room').addEventListener('click', async () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  await copyTextToClipboard(url);
  showShareToast(`ルーム【${code}】を作成し、招待URLをコピーしました！`);
  if (isMobileSharePreferred()) {
    invokeNativeShareFromButton({
      url,
      title: `HUMAN TOYBOX 対戦ルーム招待【${code}】`,
      message: `『HUMAN TOYBOX』でオンライン対戦しよう！リンクを開くだけでルーム【${code}】に自動合流できるよ！`
    });
  }
});
document.getElementById('btn-online-native-share').addEventListener('click', () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  invokeNativeShareFromButton({
    url,
    title: `HUMAN TOYBOX 対戦ルーム招待【${code}】`,
    message: `『HUMAN TOYBOX』でオンライン対戦しよう！リンクを開くだけでルーム【${code}】に自動合流できるよ！`
  });
});
document.getElementById('btn-online-line-share').addEventListener('click', () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  const msg = `『HUMAN TOYBOX』でオンライン対戦しよう！リンクを開くだけでルーム【${code}】に自動合流できるよ！`;
  window.open(buildLineShareUrl(msg, url), '_blank', 'noopener');
});
document.getElementById('btn-online-discord-copy').addEventListener('click', async () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  const msg = `『HUMAN TOYBOX』でオンライン対戦しよう！リンクを開くだけでルーム【${code}】に自動合流できるよ！`;
  await copyTextToClipboard(buildDiscordCopyBlock(msg, url));
  showShareToast(`Discord用のルーム【${code}】招待文＋URLをコピーしました！`);
});
document.getElementById('btn-online-x-share').addEventListener('click', () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  const msg = `実写ポーズ切り抜きパーティ『HUMAN TOYBOX』対戦募集中！リンクからルーム【${code}】へ0秒合流！`;
  window.open(buildXShareUrl(msg, url, getLang()), '_blank', 'noopener');
});
document.getElementById('btn-online-copy-url').addEventListener('click', async () => {
  const code = ensureActiveHostRoom();
  const url = buildInviteUrl(code, selectedGame);
  await copyTextToClipboard(url);
  showShareToast(`ルーム【${code}】の招待URLをコピーしました！`);
});
document.getElementById('btn-online-open-qr').addEventListener('click', () => {
  openOneClickShare({ mode: 'room', gameHint: selectedGame, tryNative: false });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  playMode = 'multi';
  document.getElementById('tab-single').classList.remove('active');
  document.getElementById('tab-multi').classList.add('active');
  document.getElementById('multi-subbar').classList.remove('hidden');
  p2p.joinRoom(document.getElementById('room-code-input').value, getP1Fighter(), userNames.p1);
  trackAnalyticsEvent('online_room_action', { action: 'join', lang: getLang() });
});
document.getElementById('btn-steal-fighter').addEventListener('click', async () => {
  if (!p2p.remoteFighter || p2p.remoteFighter.allowShare === false) return;
  const incoming = p2p.remoteFighter;
  if (deck.length >= MAX_DECK_SIZE) {
    openDeckReplaceModal({
      incomingFighters: [incoming],
      onResolved: ({ replacedNames }) => {
        updateLobbyCounts();
        speakFastBrowserVoice('図鑑にゲット！');
        showShareToast(t(`「${replacedNames[0] || '選択キャラ'}」と入れ替えて「${incoming.title}」を保存しました！`, `Replaced "${replacedNames[0] || 'selected fighter'}" with "${incoming.title}"!`));
      }
    });
    return;
  }
  deck.unshift(incoming);
  await saveDeck(deck);
  updateLobbyCounts();
  speakFastBrowserVoice('図鑑にゲット！');
  showShareToast(`「${incoming.title}」をデッキに保存しました！`);
});
document.getElementById('btn-block-remote').addEventListener('click', () => {
  openDeckConfirmModal({
    title: '対戦相手を通報・ブロック',
    message: 'この対戦相手を通報・切断し、今後の再入室をローカルブロックしますか？',
    okLabel: 'ブロックする',
    okTone: 'pink',
    onConfirm: () => {
      p2p.blockCurrentRemoteAndDisconnect();
      document.getElementById('remote-fighter-box').classList.add('hidden');
      syncSafeModeUI();
      updateToyboxWaitingRoomUI();
      playSE('cancel', 0.85);
      showShareToast('相手を切断し、ブロックリストに登録しました（設定画面から解除可能）');
    }
  });
});

// =========================================================
// バトル起動 ＆ アクション完全同期「READY... GO!!」カットイン
// =========================================================
const readyPausableTimers = new PausableTimers();
let confettiRaf = 0;

function stopVictoryConfetti() {
  if (confettiRaf) {
    cancelAnimationFrame(confettiRaf);
    confettiRaf = 0;
  }
  const cv = document.getElementById('confetti-canvas');
  if (cv) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
}

function startVictoryConfetti() {
  stopVictoryConfetti();
  const cv = document.getElementById('confetti-canvas');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width;
  const H = cv.height;
  const colors = ['#ffe047', '#ff2a5f', '#2ec4ff', '#38ef7d', '#ff9f1c', '#d48cff', '#ffffff'];
  const pieces = [];

  // Shoot 96 celebratory confetti ribbons from left & right party poppers + top rain!
  for (let i = 0; i < 96; i++) {
    const fromLeft = i % 3 === 0;
    const fromRight = i % 3 === 1;
    const x = fromLeft ? 30 : fromRight ? W - 30 : Math.random() * W;
    const y = (fromLeft || fromRight) ? H * 0.72 : -20 - Math.random() * 180;
    const vx = fromLeft ? (4 + Math.random() * 9) : fromRight ? -(4 + Math.random() * 9) : (Math.random() - 0.5) * 3.5;
    const vy = (fromLeft || fromRight) ? -(8 + Math.random() * 11) : (2.2 + Math.random() * 3.8);
    pieces.push({
      x,
      y,
      vx,
      vy,
      w: 8 + Math.random() * 8,
      h: 12 + Math.random() * 10,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.22,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 0.08 + Math.random() * 0.12,
      color: colors[i % colors.length]
    });
  }

  const tick = () => {
    ctx.clearRect(0, 0, W, H);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.985;
      p.vy = Math.min(5.2, p.vy + 0.22);
      p.rot += p.vRot;
      p.tilt += p.vTilt;

      if (p.y > H + 24) {
        p.y = -18;
        p.x = Math.random() * W;
        p.vy = 2.0 + Math.random() * 3.2;
        p.vx = (Math.random() - 0.5) * 2.4;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.tilt));
      ctx.fillStyle = p.color;
      ctx.strokeStyle = 'rgba(28, 16, 59, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    });
    confettiRaf = requestAnimationFrame(tick);
  };
  confettiRaf = requestAnimationFrame(tick);
}

function clearReadyTimers() {
  readyPausableTimers.clearAll();
  battleModalPaused = false;
  battleModalPausedAt = 0;
  if (activeFinishTimeline) {
    activeFinishTimeline.kill();
    activeFinishTimeline = null;
  }
  const cutin = document.getElementById('ready-cutin');
  if (cutin) {
    gsap.killTweensOf(cutin);
    cutin.classList.add('hidden');
    gsap.set(cutin, { clearProps: 'all' });
  }
  const freezeStage = document.getElementById('ko-freeze-stage');
  if (freezeStage) freezeStage.classList.add('hidden');
  const finishOv = document.getElementById('universal-finish-overlay');
  if (finishOv) {
    gsap.killTweensOf([
      finishOv,
      finishOv.querySelector('.ufo-band'),
      finishOv.querySelector('.ufo-ring'),
      finishOv.querySelector('.ufo-text')
    ]);
    finishOv.classList.add('hidden');
  }
  stopVictoryConfetti();
  stopVictoryLottie();
}

function playUniversalFinishCutin(onComplete) {
  const ov = document.getElementById('universal-finish-overlay');
  if (!ov) {
    onComplete();
    return;
  }
  if (activeFinishTimeline) {
    activeFinishTimeline.kill();
    activeFinishTimeline = null;
  }
  const band = ov.querySelector('.ufo-band');
  const ring = ov.querySelector('.ufo-ring');
  const text = ov.querySelector('.ufo-text');
  gsap.killTweensOf([ov, band, ring, text]);

  ov.classList.remove('hidden');
  playSE('gong_end', 1.0);
  battleShaderFX.triggerShockwave({
    normX: 0.5,
    normY: 0.5,
    strength: 1.05,
    chroma: 1.15,
    rainbow: 0.85,
    durationMs: 440
  });

  const tl = gsap.timeline({
    onComplete: () => {
      activeFinishTimeline = null;
      ov.classList.add('hidden');
      gsap.set([ov, band, ring, text], { clearProps: 'all' });
      onComplete();
    }
  });
  activeFinishTimeline = tl;
  tl.fromTo(band, { opacity: 0 }, { opacity: 1, duration: 0.16, ease: 'power2.out' }, 0)
    .fromTo(ring, { scale: 0.35, opacity: 0.72 }, { scale: 2.35, opacity: 0, duration: 0.52, ease: 'power2.out' }, 0)
    .fromTo(text, { scale: 0.28, opacity: 0 }, { scale: 1.04, opacity: 1, duration: 0.32, ease: 'back.out(1.75)' }, 0)
    .to(text, { scale: 1.24, opacity: 0, duration: 0.30, ease: 'power2.in' }, 1.12)
    .to(band, { opacity: 0, duration: 0.30, ease: 'power2.in' }, 1.12);
}

function playKoFreezeDramatic(loserFighter, loserName, onComplete) {
  const stage = document.getElementById('ko-freeze-stage');
  const imgEl = document.getElementById('ko-freeze-loser-img');
  const capEl = document.getElementById('ko-freeze-caption');
  const stampEl = stage?.querySelector('.ko-freeze-stamp');
  if (!stage || !imgEl) {
    onComplete();
    return;
  }

  const loserSrc = loserFighter
    ? getFighterPreviewSrcRespectingSafeMode(loserFighter, true)
    : '';
  if (loserSrc) {
    imgEl.src = loserSrc;
    imgEl.classList.remove('hidden');
  } else {
    imgEl.classList.add('hidden');
  }
  if (capEl) {
    capEl.textContent = `${loserName || '敗者'}、チーン…`;
  }

  stage.classList.remove('hidden');
  playSE('chiin', 0.88);
  gsap.killTweensOf([stage, imgEl, stampEl]);
  gsap.fromTo(stage, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: 'power2.out' });
  gsap.fromTo(
    imgEl,
    { scale: 1.05, rotation: -3 },
    { scale: 1.55, rotation: 3, duration: 0.72, ease: 'power2.out' }
  );
  if (stampEl) {
    gsap.fromTo(
      stampEl,
      { scale: 2.8, opacity: 0, rotation: -18 },
      { scale: 1, opacity: 1, rotation: -8, duration: 0.28, delay: 0.16, ease: 'back.out(2)' }
    );
  }

  readyPausableTimers.setTimeout(() => {
    stage.classList.add('hidden');
    onComplete();
  }, 780);
}

let battleLaunchAnimating = false;

function playBattleLaunchTransition(stageMode, onSwapScreen, onFullyOpen, opts = {}) {
  const overlay = document.getElementById('battle-launch-transition');
  if (!overlay) {
    onSwapScreen();
    onFullyOpen();
    return;
  }
  battleLaunchAnimating = true;
  const info = GAME_INFO[stageMode] || GAME_INFO.ohajiki;
  const kickerEl = document.getElementById('blt-kicker');
  const titleEl = document.getElementById('blt-title');
  const p1Img = document.getElementById('blt-p1-img');
  const p2Img = document.getElementById('blt-p2-img');
  const p1Nm = document.getElementById('blt-p1-name');
  const p2Nm = document.getElementById('blt-p2-name');
  const rotHint = document.getElementById('blt-rotate-hint');

  const isOnline = playMode === 'multi' && p2p.isOnline();
  let p1F = (!isOnline || p2p.role === 'host') ? getP1Fighter() : getP2Fighter();
  let p2F = (!isOnline || p2p.role === 'host') ? getP2Fighter() : getP1Fighter();
  if (!isOnline && (stageMode === 'bridge' || stageMode === 'findclone')) {
    const r = stageMode === 'findclone' ? getFindcloneActiveRoster() : getBridgeActiveRoster();
    if (r.length > 0) {
      p1F = r[0];
      p2F = r[1] || r[0];
    }
  }
  const p1Label = (!isOnline || p2p.role === 'host') ? userNames.p1 : (p2p.remotePlayerName || 'ホスト1P');
  const p2Label = playMode === 'single' ? 'CPU' : (isOnline ? (p2p.role === 'host' ? (p2p.remotePlayerName || 'ゲスト2P') : userNames.p1) : userNames.p2);

  const myAvatarUrl = loadProfileAvatarDataUrl();
  const p1CustomAvatar = (!isOnline || p2p.role === 'host') ? myAvatarUrl : null;
  const p2CustomAvatar = (isOnline && p2p.role === 'guest') ? myAvatarUrl : null;

  if (kickerEl) kickerEl.textContent = gpActive ? `GRAND PRIX ${gpStageIdx + 1}/${getActiveGpOrder().length}` : (info.num || 'NEXT BATTLE');
  if (titleEl) titleEl.textContent = translateDynamicText(info.title || 'HUMAN TOYBOX');
  if (p1Img) {
    if (p1CustomAvatar) {
      p1Img.src = p1CustomAvatar;
      p1Img.classList.add('is-profile-avatar');
    } else {
      p1Img.classList.remove('is-profile-avatar');
      if (p1F) applyFighterPreview(p1F, p1Img);
    }
  }
  if (p2Img) {
    if (p2CustomAvatar) {
      p2Img.src = p2CustomAvatar;
      p2Img.classList.add('is-profile-avatar');
    } else {
      p2Img.classList.remove('is-profile-avatar');
      if (p2F) applyFighterPreview(p2F, p2Img);
    }
  }
  if (p1Nm) p1Nm.textContent = p1Label;
  if (p2Nm) p2Nm.textContent = p2Label;

  // タイマン乱闘 × スマホ縦持ち時は「横画面に持ち替えよう！」を表示して余裕の2.2秒準備時間を確保！
  const needsRotatePrep = stageMode === 'ragdoll' && window.innerWidth <= 859 && window.innerHeight > window.innerWidth;
  if (rotHint) rotHint.classList.toggle('hidden', !needsRotatePrep);

  const sunburst = overlay.querySelector('.tlt-sunburst');
  const ring = overlay.querySelector('.tlt-burst-ring');
  const stage = overlay.querySelector('.blt-stage');
  const stars = overlay.querySelectorAll('.tlt-st');

  gsap.killTweensOf([overlay, sunburst, ring, stage, ...stars]);
  overlay.classList.remove('hidden');
  if (opts.playSound) {
    playSE('confirm_big', 0.92);
  }

  const swapAt = needsRotatePrep ? 1.55 : 0.92;
  const fadeAt = swapAt + 0.10;

  const tl = gsap.timeline({
    onComplete: () => {
      overlay.classList.add('hidden');
      gsap.set([overlay, sunburst, ring, stage, ...stars], { clearProps: 'all' });
      battleLaunchAnimating = false;
      onFullyOpen();
    }
  });

  tl.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.24, ease: 'power2.out' }, 0)
    .fromTo(ring, { scale: 0.14, opacity: 1 }, { scale: 2.35, opacity: 0, duration: 0.85, ease: 'power2.out' }, 0.06)
    .fromTo(sunburst, { scale: 0.55, rotation: -30, opacity: 0 }, { scale: 1.15, rotation: 35, opacity: 1, duration: swapAt, ease: 'power2.out' }, 0.04)
    .fromTo(stage, { scale: 0.34, rotation: -5, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.42, ease: 'back.out(1.9)' }, 0.10)
    .fromTo(stars, { scale: 0, opacity: 0 }, { scale: 1.15, opacity: 1, duration: 0.40, stagger: 0.045, ease: 'back.out(2.1)' }, 0.16)
    .add(() => {
      onSwapScreen();
    }, swapAt)
    .to(stage, { scale: 1.16, opacity: 0, duration: 0.34, ease: 'power2.in' }, fadeAt)
    .to(stars, { scale: 1.45, opacity: 0, duration: 0.32, ease: 'power2.in' }, fadeAt)
    .to(overlay, { opacity: 0, duration: 0.42, ease: 'power2.inOut' }, fadeAt + 0.08);
}

function startModeOrGP(mode, triggeredRemotely = false, forcedSeed = null, isQuickRematch = false) {
  if (battleLaunchAnimating) return;
  const preIsOnline = playMode === 'multi' && p2p.isOnline();
  const preP1 = (!preIsOnline || p2p.role === 'host') ? getP1Fighter() : getP2Fighter();
  const preP2 = (!preIsOnline || p2p.role === 'host') ? getP2Fighter() : getP1Fighter();
  if (!preP1 || !preP2) {
    showShareToast(t('キャラデータを準備中です…少しだけ待ってください', 'Loading fighter data... Please wait a moment.'));
    return;
  }
  if (!triggeredRemotely && playMode === 'multi' && !p2p.isOnline()) {
    returnScreenFromOnline = 'screen-game-prep';
    updateToyboxWaitingRoomUI();
    syncSafeModeUI();
    showScreen('screen-online');
    showShareToast(t('オンライン対戦にはルーム合流が必要です！', 'Join an online room to start a match!'));
    return;
  }
  if (!triggeredRemotely && isOnlineGuest()) {
    showShareToast(t('ホスト（1P）がバトルを開始します！「準備OK！」を押して待とう', 'Host (1P) starts the match! Tap READY! and wait.'));
    return;
  }
  onlineGuestReady = false;
  lastLaunchWasRematch = Boolean(isQuickRematch);
  currentMatchSeed = forcedSeed || Math.floor(Math.random() * 899999 + 100000);
  if (!triggeredRemotely && playMode === 'multi' && p2p.isOnline()) {
    const useGpStd = mode === 'grandprix';
    p2p.sendStartMatch(
      mode,
      useGpStd ? GP_STANDARD_RULES.ohajikiTargetWins : ohajikiTargetWins,
      currentMatchSeed,
      useGpStd ? GP_STANDARD_RULES.ohajikiGimmickDensity : ohajikiGimmickDensity,
      'turn', false,
      useGpStd ? 'standard' : ohajikiChaosMode,
      gpCourseMode,
      useGpStd ? GP_STANDARD_RULES.ohajikiStageTheme : ohajikiStageTheme,
      useGpStd ? GP_STANDARD_RULES.ohajikiSizeMode : ohajikiSizeMode,
      useGpStd
        ? { ...GP_STANDARD_RULES, isGrandPrix: true }
        : {
          ragdollTargetWins,
          ragdollStageMode,
          bridgeStageMode,
          bridgeSizeMode,
          bridgeWindMode,
          bridgeTurnSec,
          wallholeWalls,
          wallholeSpeed,
          wallholeCourse,
          wallholeLives,
          findcloneTargetWins,
          findcloneCrowd: 'normal'
        }
    );
  }
  const targetStage = mode === 'grandprix'
    ? (() => { gpActive = true; gpStageIdx = 0; gpWins = 0; gpRunStageLogs = []; lastSoloGpAssessment = null; return getActiveGpOrder()[0]; })()
    : (() => { gpActive = false; gpRunStageLogs = []; return mode; })();

  if (isQuickRematch) {
    launchSingleStage(targetStage, false);
    return;
  }
  playBattleLaunchTransition(
    targetStage,
    () => launchSingleStage(targetStage, true),
    () => startReadyGoSequence(targetStage),
    { playSound: Boolean(triggeredRemotely) }
  );
}

function launchSingleStage(stageMode, deferReadyIntro = false) {
  activeBattleStageMode = stageMode;
  clearReadyTimers();
  if (mcShoutRevertTimer) clearTimeout(mcShoutRevertTimer);
  if (activeGame) activeGame.destroy();

  matchStartedAt = performance.now();

  const koOverlay = document.getElementById('ko-overlay');
  const koText = document.getElementById('ko-text');
  const koSub = document.getElementById('ko-sub');
  const koAward = document.getElementById('ko-funny-award');
  const koRecBadge = document.getElementById('ko-new-record');
  koOverlay.classList.add('hidden');
  koSub.classList.add('hidden');
  koAward.classList.add('hidden');
  document.getElementById('ko-gp-rank-bar')?.classList.add('hidden');
  document.getElementById('ko-score-ribbon')?.classList.add('hidden');
  if (koRecBadge) koRecBadge.classList.add('hidden');
  document.getElementById('btn-next-gp').classList.add('hidden');

  const showSharedStamps = stageMode !== 'bridge' && stageMode !== 'ragdoll' && stageMode !== 'wallhole';
  const stageBox = document.getElementById('battle-stage-box');
  if (stageBox) {
    stageBox.classList.toggle('has-sub-controls', false);
    stageBox.classList.toggle('has-ohajiki-stack', stageMode === 'ohajiki');
    stageBox.classList.toggle('has-bridge-dock', stageMode === 'bridge');
    stageBox.classList.toggle('has-ragdoll-dock', stageMode === 'ragdoll');
    stageBox.classList.toggle('has-wallhole-dock', stageMode === 'wallhole');
    stageBox.classList.toggle('has-findclone-dock', stageMode === 'findclone');
    stageBox.classList.toggle('has-stamp-dock', false);
  }
  document.body.classList.toggle('ohajiki-battle-active', stageMode === 'ohajiki');
  document.body.classList.toggle('bridge-battle-active', stageMode === 'bridge');
  document.body.classList.toggle('ragdoll-battle-active', stageMode === 'ragdoll');
  document.body.classList.toggle('wallhole-battle-active', stageMode === 'wallhole');
  document.body.classList.toggle('findclone-battle-active', stageMode === 'findclone');

  const hotPop = document.getElementById('hot-commentary-pop');
  if (hotPop) hotPop.classList.add('hidden');

  const gpBadge = document.getElementById('gp-progress-badge');
  if (gpActive) {
    gpBadge.classList.remove('hidden');
    gpBadge.textContent = `GP ${gpStageIdx + 1}/${getActiveGpOrder().length}`;
  } else {
    gpBadge.classList.add('hidden');
  }

  document.getElementById('ohajiki-controls').classList.toggle('hidden', stageMode !== 'ohajiki');
  document.getElementById('bridge-controls').classList.toggle('hidden', stageMode !== 'bridge');
  document.getElementById('ragdoll-controls').classList.toggle('hidden', stageMode !== 'ragdoll');
  document.getElementById('wallhole-controls').classList.toggle('hidden', stageMode !== 'wallhole');
  document.getElementById('battle-stamp-dock')?.classList.toggle('hidden', !showSharedStamps);
  if (stageMode === 'wallhole') {
    // しょうがいパニックはバランスタワーと同じ画面左横の透過スタンプ位置へ配置（CSS制御のためインライン座標はクリア）
    updateTowerStampFabLayout({ visible: true, leftPx: null, bottomPx: null });
  } else {
    updateTowerStampFabLayout({ visible: stageMode === 'ragdoll', leftPx: 0, bottomPx: 8 });
  }

  currentTurnGuidance = GAME_INFO[stageMode]?.title || 'HUMAN TOYBOX';
  setMcDogSpeech(currentTurnGuidance, false);
  showScreen('screen-battle');
  setBgmTrack(stageMode);

  const canvas = document.getElementById('battle-canvas');
  const isOnline = playMode === 'multi' && p2p.isOnline();
  const isLocal2P = false;

  const p1F = (!isOnline || p2p.role === 'host') ? getP1Fighter() : getP2Fighter();
  const p2F = (!isOnline || p2p.role === 'host') ? getP2Fighter() : getP1Fighter();

  const matchModeTag = gpActive ? 'gp' : (isOnline ? 'online' : (isLocal2P ? 'local2p' : 'cpu'));
  const usesCustomFighter = Boolean(
    (p1F && !p1F.starterPhotoVersion) || (isLocal2P && p2F && !p2F.starterPhotoVersion)
  );
  trackAnalyticsEvent('match_start', {
    game: stageMode,
    mode: matchModeTag,
    custom_fighter: usesCustomFighter,
    lang: getLang()
  });
  reportGamePlayForPopularity(stageMode);

  const netBridge = isOnline
    ? { role: p2p.role, send: (payload) => p2p.sendGameAction(payload) }
    : null;

  const bridgeRoster = stageMode === 'bridge'
    ? (gpActive
      ? [p1F, ...(p2F && p2F.id !== p1F?.id ? [p2F] : []), ...deck.filter((f) => f && f.id !== p1F?.id && f.id !== p2F?.id)].slice(0, MAX_BRIDGE_PICK)
      : getBridgeActiveRoster())
    : stageMode === 'findclone'
      ? (gpActive
        ? deck.slice()
        : isOnline
          ? [p1F, ...(p2F && p2F.id !== p1F?.id ? [p2F] : []), ...deck.filter((f) => f && f.id !== p1F?.id && f.id !== p2F?.id)]
          : getFindcloneActiveRoster())
      : deck;
  const effectiveP1F = (stageMode === 'bridge' || stageMode === 'findclone') ? (bridgeRoster[0] || p1F) : p1F;
  const effectiveP2F = (stageMode === 'bridge' || stageMode === 'findclone') ? (bridgeRoster[1] || bridgeRoster[0] || p2F) : p2F;
  const myFighter = (isOnline && p2p.role === 'guest') ? effectiveP2F : effectiveP1F;

  const myProfileAvatarImg = getProfileAvatarImage();
  const p1AvatarImg = (!isOnline || p2p.role === 'host') ? myProfileAvatarImg : null;
  const p2AvatarImg = (isOnline && p2p.role === 'guest') ? myProfileAvatarImg : null;

  const applyWinLoseStyle = (won) => {
    koText.textContent = won ? 'YOU WIN!' : 'YOU LOSE...';
    koText.classList.toggle('is-win', Boolean(won));
    koText.classList.toggle('is-lose', !won);
    koOverlay.classList.toggle('win-bg', Boolean(won));
    koOverlay.classList.toggle('lose-bg', !won);
    stopVictoryConfetti();
    if (won) {
      playJingle('victory_fanfare', 0.56);
      const winnerDrawable = myFighter?.isSilhouetteMasked
        ? null
        : getFighterDrawable(myFighter, false);
      const winnerImgSrc = getFighterPreviewSrcRespectingSafeMode(myFighter, false);
      playVictoryLottie({ winnerDrawable, winnerImgSrc });
    } else {
      stopVictoryLottie();
    }
  };

  const syncSpBtnUI = (spState) => {
    const spBtn = document.getElementById('btn-ohajiki-sp');
    const spFill = document.getElementById('sp-gauge-fill');
    const spLbl = document.getElementById('sp-btn-label');
    if (!spBtn || !spFill || !spLbl) return;
    const pct = Math.max(0, Math.min(100, Math.round(spState.gauge || 0)));
    spFill.style.width = `${pct}%`;
    spBtn.disabled = !spState.ready;
    spBtn.classList.toggle('is-ready', Boolean(spState.ready && !spState.armed));
    spBtn.classList.toggle('is-armed', Boolean(spState.armed));
    const spShort = spState.spProfile?.short || 'SP';
    if (spState.armed) {
      spLbl.textContent = `必殺ON：${spShort}!!`;
    } else if (spState.ready) {
      spLbl.textContent = `必殺：${spShort} 発動!!`;
    } else {
      spLbl.textContent = `必殺[${spShort}] ${pct}%`;
    }
  };
  syncSpBtnUI({
    gauge: 0,
    ready: false,
    armed: false,
    remainingUses: Infinity,
    maxUses: Infinity,
    exhausted: false,
    spProfile: getFighterSpProfile(myFighter)
  });

  const syncRagdollSpBtnUI = (st = {}) => {
    const btn = document.getElementById('btn-rag-sp');
    const fill = document.getElementById('rag-sp-fill');
    if (btn && fill) {
      const pct = Math.max(0, Math.min(100, Math.round(st.mySp || 0)));
      const ready = Boolean(st.ready);
      const prof = st.spProfile || getRagdollSpProfile(myFighter);
      fill.style.height = `${pct}%`;
      btn.style.setProperty('--rag-sp-accent', prof.color || '#ffe047');
      btn.disabled = !ready;
      btn.classList.toggle('is-ready', ready);
      btn.setAttribute('aria-label', ready ? `必殺SP発動可能（${prof.short}）` : `必殺SPチャージ中`);
    }
    // 案①＆案A：見切りスロー・SP暗転中に「今押せば勝てる／返せるボタン」を金色に光らせる！
    const hint = st.hintAction || null;
    const punchBtn = document.getElementById('btn-rag-punch');
    const kickBtn = document.getElementById('btn-rag-kick');
    const guardBtn = document.getElementById('btn-rag-guard');
    punchBtn?.classList.toggle('is-counter-hint', hint === 'punch');
    kickBtn?.classList.toggle('is-counter-hint', hint === 'kick');
    guardBtn?.classList.toggle('is-counter-hint', hint === 'guard');
    btn?.classList.toggle('is-counter-hint', hint === 'sp');
    guardBtn?.classList.toggle('is-holding', Boolean(st.guardHolding));
    const isGuardCracked = Boolean(st.guardCracked);
    guardBtn?.classList.toggle('is-guard-cracked', isGuardCracked);
    if (guardBtn) {
      const regenPct = Math.max(0, Math.min(100, Number(st.guardRegenPct) || 0));
      const dashOffset = Math.round(321 * (1 - regenPct / 100));
      guardBtn.style.setProperty('--guard-regen-offset', String(dashOffset));
    }
  };
  syncRagdollSpBtnUI({ mySp: 0, ready: false, spProfile: getRagdollSpProfile(myFighter) });
  if (stageMode === 'ragdoll') {
    applyRagdollLayoutToDom(loadRagdollLayout());
  }

  // スマホ横画面ロック（対応ブラウザのみ任意実行・非対応やiOSはCSS90度仮想横画面が自動発動）
  if (stageMode === 'ragdoll' && window.innerWidth <= 920) {
    try {
      window.screen?.orientation?.lock?.('landscape')?.catch?.(() => {});
    } catch (_) { /* ignore */ }
  }

  // Host is always p1 in OhajikiGame, Guest is p2
  const p1DisplayName = (!isOnline || p2p.role === 'host')
    ? userNames.p1
    : (p2p.remotePlayerName || 'ホスト1P');
  const p2DisplayName = playMode === 'single'
    ? 'CPU'
    : isOnline
      ? (p2p.role === 'host' ? (p2p.remotePlayerName || 'ゲスト2P') : userNames.p1)
      : userNames.p2;

  const cbs = {
    onTurn: (msg) => {
      currentTurnGuidance = msg;
      setMcDogSpeech(msg, false);
    },
    onSpUpdate: (spState) => {
      syncSpBtnUI(spState);
    },
    onRagdollSpState: (ragSp) => {
      syncRagdollSpBtnUI(ragSp);
    },
    onHighlight: () => {},
    onFinish: (_rawTitle, didWin) => {
      const matchDurationSec = Math.max(0.5, (performance.now() - matchStartedAt) / 1000);
      const stageWon = Boolean(didWin);
      let finalWin = stageWon;
      let gpIsFinalStage = false;
      let gpTotalStages = 0;
      let gpNeededWins = 0;
      if (gpActive) {
        const order = getActiveGpOrder();
        gpTotalStages = order.length;
        gpNeededWins = Math.ceil(gpTotalStages / 2);
        if (stageWon) gpWins++;
        gpIsFinalStage = gpStageIdx >= gpTotalStages - 1;
        if (gpIsFinalStage) {
          finalWin = gpWins >= gpNeededWins;
        }
      }

      const rawSummary = activeGame?.getMatchResultSummary
        ? activeGame.getMatchResultSummary()
        : {
          p1Name: p1DisplayName,
          p2Name: p2DisplayName,
          p1Wins: stageWon ? 1 : 0,
          p2Wins: stageWon ? 0 : 1,
          targetWins: 1,
          turnMode: 'turn',
          p1Fighter: effectiveP1F,
          p2Fighter: effectiveP2F
        };

      const p1WonStage = typeof rawSummary.p1Won === 'boolean'
        ? rawSummary.p1Won
        : (isOnline && p2p.role === 'guest' ? !stageWon : stageWon);

      if (gpIsFinalStage) {
        lastFinishedSummary = {
          ...rawSummary,
          p1Name: p1DisplayName,
          p2Name: p2DisplayName,
          p1Wins: gpWins,
          p2Wins: Math.max(0, gpTotalStages - gpWins),
          targetWins: gpNeededWins,
          p1Won: finalWin,
          didWin: finalWin,
          stageMode: 'grandprix',
          p1AvatarImg,
          p2AvatarImg,
          modeTitle: 'H-1グランプリ 総合結果'
        };
      } else {
        lastFinishedSummary = {
          ...rawSummary,
          p1Won: p1WonStage,
          didWin: finalWin,
          stageMode,
          p1AvatarImg: rawSummary.p1AvatarImg || p1AvatarImg,
          p2AvatarImg: rawSummary.p2AvatarImg || p2AvatarImg,
          modeTitle: (stageMode === 'ohajiki' && !gpActive && ohajikiChaosMode !== 'standard' && CHAOS_MODES[ohajikiChaosMode])
            ? CHAOS_MODES[ohajikiChaosMode].badge
            : `${GAME_INFO[stageMode]?.title || 'HUMAN TOYBOX'} 対戦結果`
        };
      }

      // 通算人斬りカウンターON時、1P勝利（または100人斬り撃破数）を自動加算！
      if (streamerStreakState.enabled) {
        if (stageMode === 'ohajiki' && !gpActive && ohajikiChaosMode === 'hundred_slash') {
          streamerStreakState.count += (rawSummary.p1Wins || 0);
        } else if (stageWon) {
          streamerStreakState.count += 1;
        }
        saveStreamerStreakState();
        syncStreamerCounterUI();
        syncSafeModeUI();
        updateToyboxWaitingRoomUI();
      }

      // Update personal bests & streak
      const recRes = recordMatchOutcome(stageMode, finalWin, {
        durationSec: matchDurationSec,
        maxKmh: lastFinishedSummary?.maxKmh || 0,
        stackCount: lastFinishedSummary?.stackCount || 0,
        wallsPassed: lastFinishedSummary?.wallsPassed || 0
      });
      const myIsGuest = Boolean(isOnline && p2p.role === 'guest');
      const isSoloGpMatch = Boolean(gpActive && playMode === 'single' && !isOnline && !isLocal2P);
      if (isSoloGpMatch) {
        gpRunStageLogs.push({
          stageMode,
          didWin: stageWon,
          durationSec: matchDurationSec,
          maxKmh: rawSummary?.maxKmh || 0,
          myWins: rawSummary?.p1Wins || 0,
          myLosses: rawSummary?.p2Wins || 0,
          stackCount: rawSummary?.stackCount || 0,
          myHits: rawSummary?.myHits || 0,
          myCounters: rawSummary?.myCounters || 0,
          wallsPassed: rawSummary?.wallsPassed || 0,
          myHearts: rawSummary?.myHearts ?? 0,
          maxHearts: rawSummary?.maxHearts || 0,
          wrongAttempts: rawSummary?.wrongAttempts
        });
        if (gpIsFinalStage) {
          const gpRankRes = recordSoloGpRun({
            course: gpCourseMode,
            difficulty: ohajikiCpuDifficulty,
            wins: gpWins,
            didWinGp: finalWin,
            stageLogs: gpRunStageLogs
          });
          lastSoloGpAssessment = gpRankRes.assessment;
        }
      }
      const latestGpTierIdx = getGpRankViewInfo().tierIdx;
      const titleUnlockRes = evaluateAndUnlockTitles({
        type: 'match_finish',
        stageMode,
        didWin: finalWin,
        durationSec: matchDurationSec,
        maxKmh: lastFinishedSummary?.maxKmh || 0,
        myWins: myIsGuest ? (rawSummary.p2Wins || 0) : (rawSummary.p1Wins || 0),
        myLosses: myIsGuest ? (rawSummary.p1Wins || 0) : (rawSummary.p2Wins || 0),
        stackCount: lastFinishedSummary?.stackCount || 0,
        maxHeightMeters: lastFinishedSummary?.maxHeightMeters || 0,
        myHits: lastFinishedSummary?.myHits || 0,
        myCounters: lastFinishedSummary?.myCounters || 0,
        wallsPassed: lastFinishedSummary?.wallsPassed || 0,
        myHearts: lastFinishedSummary?.myHearts ?? 0,
        maxHearts: lastFinishedSummary?.maxHearts || 0,
        wrongAttempts: lastFinishedSummary?.wrongAttempts,
        gpWon: Boolean(gpIsFinalStage && finalWin),
        gpCourse: gpCourseMode,
        gpTierIdx: latestGpTierIdx,
        isOnline: Boolean(isOnline),
        records: recRes.records
      });
      notifyNewTitles(titleUnlockRes.newlyUnlocked);
      trackAnalyticsEvent('match_finish', {
        game: stageMode,
        mode: matchModeTag,
        duration_bucket: bucketDurationSec(matchDurationSec),
        lang: getLang()
      });
      syncLobbyRecordBadges();
      syncGpRankPrepUI();

      const revealResultOverlay = () => {
        const guestLockedResult = isOnlineGuest();
        if (gpActive) {
          if (!gpIsFinalStage) {
            koSub.textContent = `GP 第${gpStageIdx + 1}/${gpTotalStages}戦終了（現在 ${gpWins}勝）`;
            koSub.classList.remove('hidden');
            applyWinLoseStyle(finalWin);
            document.getElementById('btn-next-gp').classList.toggle('hidden', guestLockedResult);
            document.getElementById('btn-rematch').classList.add('hidden');
            document.getElementById('btn-next-random-game')?.classList.add('hidden');
          } else {
            koSub.textContent = `GP 最終結果: ${gpTotalStages}戦中 ${gpWins}勝！`;
            koSub.classList.remove('hidden');
            applyWinLoseStyle(finalWin);
            document.getElementById('btn-rematch').classList.toggle('hidden', guestLockedResult);
            document.getElementById('btn-next-random-game')?.classList.toggle('hidden', guestLockedResult);
          }
        } else {
          koSub.classList.add('hidden');
          applyWinLoseStyle(finalWin);
          document.getElementById('btn-rematch').classList.toggle('hidden', guestLockedResult);
          document.getElementById('btn-next-random-game')?.classList.toggle('hidden', guestLockedResult);
        }
        syncOnlineRoleControlsUI();

        if (koRecBadge) {
          if (recRes.isNewRecord && recRes.headline) {
            koRecBadge.textContent = `NEW RECORD!! ${recRes.headline}`;
            koRecBadge.classList.remove('hidden');
          } else if (recRes.records.currentStreak >= 2 && finalWin) {
            koRecBadge.textContent = `現在 ${recRes.records.currentStreak} 連勝中!!`;
            koRecBadge.classList.remove('hidden');
          } else {
            koRecBadge.classList.add('hidden');
          }
        }

        // B-10: 紙ステッカー2行スコア帯を最新スタッツで更新！
        const scoreRibbon = document.getElementById('ko-score-ribbon');
        const scoreMain = document.getElementById('ko-score-main');
        const scoreStat = document.getElementById('ko-score-stat');
        if (scoreRibbon && scoreMain && scoreStat && lastFinishedSummary) {
          const s = lastFinishedSummary;
          if (s.stageMode === 'bridge') {
            const stackCnt = s.stackCount || 0;
            const meters = Number.isFinite(s.maxHeightMeters) ? `${s.maxHeightMeters.toFixed(1)}m` : '';
            scoreMain.textContent = `${stackCnt}体積み ${meters}`.trim();
          } else {
            scoreMain.textContent = `${s.p1Name}  ${s.p1Wins} - ${s.p2Wins}  ${s.p2Name}`;
          }
          const mins = Math.floor(matchDurationSec / 60);
          const secs = String(Math.floor(matchDurationSec % 60)).padStart(2, '0');
          const highlightBits = [`試合時間 ${mins}:${secs}`];
          if (s.maxKmh > 0) highlightBits.unshift(`最高 ${Math.round(s.maxKmh)}km/h`);
          else if (s.stageMode === 'wallhole' && Number.isFinite(s.wallsPassed)) highlightBits.unshift(`突破 ${s.wallsPassed}/${s.targetWins}枚`);
          scoreStat.textContent = highlightBits.join(' ／ ');
          scoreRibbon.classList.remove('hidden');
        }

        // 一言評価（芸術的自爆王など）は表示せずスッキリさせる
        koAward.classList.add('hidden');
        const koGpBar = document.getElementById('ko-gp-rank-bar');
        const koGpSum = document.getElementById('ko-gp-rank-summary');
        const koGpBtn = document.getElementById('btn-ko-open-gp-cert');
        if (koGpBar && koGpSum) {
          if (isSoloGpMatch && gpIsFinalStage && lastSoloGpAssessment) {
            const info = getGpRankViewInfo();
            const as = lastSoloGpAssessment;
            const sign = as.deltaPt > 0 ? `+${as.deltaPt}` : `${as.deltaPt}`;
            koGpBar.classList.toggle('is-promoted', Boolean(as.promoted));
            if (as.promoted) {
              koGpSum.textContent = t(
                `昇段!! 【${info.rankName}】認定！ (${sign}pt)`,
                `PROMOTED!! 【${info.rankName}】 (${sign} pt)`
              );
            } else if (as.floorProtected) {
              koGpSum.textContent = t(
                `段位pt ±0pt（${info.rankName} 降段保護）`,
                `Rank ±0 pt (${info.rankName} Protected)`
              );
            } else {
              koGpSum.textContent = t(
                `段位pt ${sign}pt（現在：${info.rankName} / ${info.points}pt）`,
                `Rank ${sign} pt (${info.rankName} / ${info.points} pt)`
              );
            }
            if (koGpBtn) koGpBtn.textContent = t('認定証を見る', 'Certificate');
            koGpBar.classList.remove('hidden');
          } else {
            koGpBar.classList.add('hidden');
          }
        }
        koOverlay.classList.remove('hidden');
        gsap.fromTo('#ko-text', { scale: 0.3, rotation: -8 }, { scale: 1, rotation: 0, duration: 0.52, ease: 'elastic.out(1.1, 0.4)' });
        if (scoreRibbon) {
          gsap.fromTo(scoreRibbon, { y: 18, opacity: 0, rotation: -4 }, { y: 0, opacity: 1, rotation: -1.4, duration: 0.38, delay: 0.14, ease: 'back.out(1.7)' });
        }
      };

      if (stageMode === 'bridge') {
        revealResultOverlay();
      } else {
        playUniversalFinishCutin(() => {
          playSE(finalWin ? 'cheer_win' : 'clap_lose', 0.9);
          revealResultOverlay();
        });
      }
    },
    onStampFabLayout: (layout) => {
      updateTowerStampFabLayout(layout);
    }
  };

  const useGpStdRules = gpActive;
  const effOhajikiWins = useGpStdRules ? GP_STANDARD_RULES.ohajikiTargetWins : ohajikiTargetWins;
  const effOhajikiDensity = useGpStdRules ? GP_STANDARD_RULES.ohajikiGimmickDensity : ohajikiGimmickDensity;
  const effOhajikiStage = useGpStdRules ? GP_STANDARD_RULES.ohajikiStageTheme : ohajikiStageTheme;
  const effOhajikiSize = useGpStdRules ? GP_STANDARD_RULES.ohajikiSizeMode : ohajikiSizeMode;

  const gameOpts = {
    net: netBridge,
    isLocal2P,
    p1Name: p1DisplayName,
    p2Name: p2DisplayName,
    p1AvatarImg,
    p2AvatarImg,
    targetWins: effOhajikiWins,
    gimmickDensity: effOhajikiDensity,
    cpuDifficulty: ohajikiCpuDifficulty,
    turnMode: 'turn',
    stageTheme: effOhajikiStage,
    sizeMode: effOhajikiSize,
    bigEveryone: effOhajikiSize === 'big',
    chaosMode: 'standard',
    bridgeStage: useGpStdRules ? GP_STANDARD_RULES.bridgeStageMode : bridgeStageMode,
    bridgeSizeMode: useGpStdRules ? GP_STANDARD_RULES.bridgeSizeMode : bridgeSizeMode,
    bridgeWindMode: useGpStdRules ? GP_STANDARD_RULES.bridgeWindMode : bridgeWindMode,
    bridgeTurnSec: useGpStdRules ? GP_STANDARD_RULES.bridgeTurnSec : bridgeTurnSec,
    ragdollTargetWins: useGpStdRules ? GP_STANDARD_RULES.ragdollTargetWins : ragdollTargetWins,
    ragdollStage: useGpStdRules ? GP_STANDARD_RULES.ragdollStageMode : ragdollStageMode,
    wallholeWalls: useGpStdRules ? GP_STANDARD_RULES.wallholeWalls : wallholeWalls,
    wallholeSpeed: useGpStdRules ? GP_STANDARD_RULES.wallholeSpeed : wallholeSpeed,
    wallholeCourse: useGpStdRules ? GP_STANDARD_RULES.wallholeCourse : wallholeCourse,
    wallholeLives: useGpStdRules ? GP_STANDARD_RULES.wallholeLives : wallholeLives,
    findcloneTargetWins: useGpStdRules ? GP_STANDARD_RULES.findcloneTargetWins : findcloneTargetWins,
    findcloneCrowd: 'normal',
    bestStackCount: loadRecords().bridgeBestStack || 0,
    rosterPool: bridgeRoster,
    streamerCounterOn: streamerStreakState.enabled,
    streamerStreak: streamerStreakState.count,
    matchSeed: currentMatchSeed + (gpActive ? gpStageIdx * 101 : 0)
  };
  if (stageMode === 'ohajiki') {
    activeGame = new OhajikiGame(canvas, p1F, p2F, cbs, gameOpts);
  } else if (stageMode === 'bridge') {
    activeGame = new KumitaisoBridgeGame(canvas, effectiveP1F, effectiveP2F, cbs, gameOpts);
  } else if (stageMode === 'ragdoll') {
    activeGame = new RagdollBrawlGame(canvas, p1F, p2F, cbs, gameOpts);
  } else if (stageMode === 'wallhole') {
    activeGame = new WallHoleGame(canvas, p1F, p2F, cbs, gameOpts);
  } else {
    activeGame = new FindCloneGame(canvas, effectiveP1F, effectiveP2F, cbs, gameOpts);
  }
  p2p.gameEventHandler = (payload) => activeGame?.onNetworkAction?.(payload);
  activeGame.start();
  if (!deferReadyIntro) {
    startReadyGoSequence(stageMode);
  }
}

function startReadyGoSequence(stageMode) {
  const canvas = document.getElementById('battle-canvas');
  const cutin = document.getElementById('ready-cutin');
  if (!cutin || !activeGame) return;
  const isFightBattle = stageMode === 'ohajiki' || stageMode === 'ragdoll';
  const roundSubLabel = (stageMode === 'ohajiki' && ohajikiChaosMode !== 'standard')
    ? CHAOS_MODES[ohajikiChaosMode].short
    : 'ROUND 1';
  gsap.killTweensOf(cutin);
  cutin.innerHTML = isFightBattle
    ? `<div class="ready-cutin-card"><small>${roundSubLabel}</small><span>READY...</span></div>`
    : '<div class="ready-cutin-card"><span>READY...</span></div>';
  cutin.classList.remove('hidden');
  gsap.fromTo(cutin, { scale: 0.45, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.34, ease: 'back.out(1.7)' });

  const readyDelayMs = lastLaunchWasRematch ? 820 : 1180;
  const fadeOutDelayMs = lastLaunchWasRematch ? 1480 : 1960;

  readyPausableTimers.setTimeout(() => {
    cutin.innerHTML = isFightBattle
      ? `<div class="ready-cutin-card is-fight"><small>${roundSubLabel}</small><span>FIGHT!!</span></div>`
      : '<div class="ready-cutin-card is-fight"><span>GO!!</span></div>';
    playSE('gong_start', 0.94);
    gsap.fromTo(cutin, { scale: 1.32, opacity: 1 }, { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(1.8)' });
  }, readyDelayMs);

  readyPausableTimers.setTimeout(() => {
    gsap.to(cutin, {
      scale: 1.15,
      opacity: 0,
      duration: 0.24,
      ease: 'power2.in',
      onComplete: () => {
        cutin.classList.add('hidden');
        gsap.set(cutin, { scale: 1, opacity: 1 });
        readyPausableTimers.setTimeout(() => {
          activeGame?.unlockAfterGo?.();
        }, 140);
      }
    });
  }, fadeOutDelayMs);
}

function handleLaunchOrGuestReadyClick() {
  if (playMode === 'multi' && !p2p.isOnline()) {
    returnScreenFromOnline = 'screen-game-prep';
    updateToyboxWaitingRoomUI();
    syncSafeModeUI();
    showScreen('screen-online');
    showShareToast(t('まずはルームを作るか、4桁番号で参加しよう！', 'Create a room or enter a 4-digit code to join!'));
    return;
  }
  if (isOnlineGuest()) {
    onlineGuestReady = !onlineGuestReady;
    p2p.sendGuestReady(onlineGuestReady);
    playSE(onlineGuestReady ? 'confirm' : 'cancel', 0.82);
    syncOnlineRoleControlsUI();
    showShareToast(
      onlineGuestReady
        ? t('準備OK！をホストへ送りました', 'Sent READY! status to Host')
        : t('準備OKを解除しました', 'Canceled READY status')
    );
    return;
  }
  startModeOrGP(selectedGame, false, null, false);
}
document.getElementById('btn-launch-match').addEventListener('click', handleLaunchOrGuestReadyClick);
document.getElementById('btn-launch-match-mobile')?.addEventListener('click', handleLaunchOrGuestReadyClick);
document.getElementById('btn-next-gp').addEventListener('click', () => {
  if (isOnlineGuest()) return;
  const order = getActiveGpOrder();
  if (!gpActive || battleLaunchAnimating || gpStageIdx + 1 >= order.length) return;
  gpStageIdx++;
  lastLaunchWasRematch = false;
  try { window.screen?.orientation?.unlock?.(); } catch (_) {}
  const nextStage = order[gpStageIdx];
  if (isOnlineHost()) {
    p2p.sendStartMatch(
      nextStage,
      GP_STANDARD_RULES.ohajikiTargetWins,
      currentMatchSeed + gpStageIdx * 101,
      GP_STANDARD_RULES.ohajikiGimmickDensity,
      'turn', false,
      'standard',
      gpCourseMode,
      GP_STANDARD_RULES.ohajikiStageTheme,
      GP_STANDARD_RULES.ohajikiSizeMode,
      { ...GP_STANDARD_RULES, isGrandPrix: true }
    );
  }
  playBattleLaunchTransition(
    nextStage,
    () => launchSingleStage(nextStage, true),
    () => startReadyGoSequence(nextStage)
  );
});
document.getElementById('btn-rematch').addEventListener('click', () => {
  if (isOnlineGuest()) return;
  startModeOrGP(selectedGame, false, null, true);
});

// 🎲 Seamless Next-Game switcher right from Result screen (keeps fighters & P2P room!)
document.getElementById('btn-next-random-game')?.addEventListener('click', () => {
  if (isOnlineGuest()) return;
  playSE('confirm_big', 0.86);
  const curIdx = NEXT_GAME_CYCLE.indexOf(selectedGame);
  const nextGame = NEXT_GAME_CYCLE[(curIdx + 1) % NEXT_GAME_CYCLE.length];
  selectedGame = nextGame;
  const info = GAME_INFO[selectedGame];
  if (info) {
    showShareToast(t(`🎲 次の種目「${info.title}」へ即チェンジ！`, `🎲 Switching to ${translateDynamicText(info.title)}!`));
  }
  startModeOrGP(selectedGame, false, null, true);
});

// 📱 Mobile 5-Tab Thumb Toolbar controller for AI Cutout Studio (Gartic Phone style)
function setCutoutMobileTab(tabKey) {
  const col = document.querySelector('.cutout-tools-col');
  if (!col) return;
  col.dataset.activeTab = tabKey;
  document.querySelectorAll('.cutout-mtab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.ctab === tabKey);
  });
  if (tabKey === 'capture') {
    requestAnimationFrame(() => fitPoseGachaOneLine());
  }
}
document.querySelectorAll('.cutout-mtab').forEach((btn) => {
  btn.addEventListener('click', () => {
    playSE('pop', 0.72);
    setCutoutMobileTab(btn.dataset.ctab);
  });
});
// 写真選択後：そのまま切抜・顔隠しスタジオボタンを強調して案内！
['photo-input', 'camera-input'].forEach((id) => {
  document.getElementById(id)?.addEventListener('change', () => {
    const studioBtn = document.getElementById('btn-open-photo-editor');
    if (studioBtn) {
      gsap.fromTo(studioBtn, { scale: 0.94 }, { scale: 1.03, duration: 0.25, yoyo: true, repeat: 1, ease: 'power2.out' });
    }
  });
});

// =========================================================
// 決着瞬間1枚シェア画像（3構図ワンタップ切替・保存・共有・Xポスト）モーダル制御
// =========================================================
let resultCollageModPromise = null;
let activeCollageTemplate = 'news';
let activeCollageVariant = 0;
let activeCollageRenderSeq = 0;
let currentCollageBlob = null;
let currentCollageDataUrl = '';
let currentCollageMeta = null;
const collageSessionCache = new Map();
const savedAlbumDedupeKeys = new Set();

let activeAlbumTplFilter = 'all';
let albumEntriesCache = [];
let activeAlbumDetailEntry = null;

function hashShortKey(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function getAlbumTemplateLabel(tpl) {
  if (tpl === 'podium') return t('表彰台', 'Podium');
  if (tpl === 'variety') return t('特番', 'Variety');
  return t('号外新聞', 'News Extra');
}

function getAlbumModeLabel(mode) {
  if (mode === 'grandprix') return t('H-1グランプリ', 'H-1 Grand Prix');
  const map = {
    ohajiki: t('おはじきスマッシュ', 'Ohajiki Smash'),
    bridge: t('ぐらぐらバランスタワー', 'Wobble Tower'),
    ragdoll: t('ぼこすかタイマンバトル', 'Slapstick 1v1'),
    wallhole: t('ドキドキしょうがいパニック', 'Panic Obstacle Run'),
    findclone: t('ぞろぞろニセモノかくれんぼ', 'Find the Faker')
  };
  return map[mode] || 'HUMAN TOYBOX';
}

function formatAlbumDate(ts, withTime = true) {
  try {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    if (!withTime) return `${mm}/${dd}`;
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  } catch (_) {
    return '';
  }
}

async function syncAlbumSummaryBadges() {
  const cnt = await getScoopCount();
  const ratio = `${cnt} / ${MAX_ALBUM_ITEMS}`;
  const miniEl = document.getElementById('customize-album-count');
  if (miniEl) miniEl.textContent = ratio;
  const badgeEl = document.getElementById('scoop-album-count-badge');
  if (badgeEl) badgeEl.textContent = ratio;
}

function syncCollageSaveAlbumButton() {
  const btn = document.getElementById('btn-collage-save-album');
  const lbl = document.getElementById('btn-collage-save-album-label');
  if (!btn || !lbl) return;
  const isSaved = Boolean(currentCollageMeta?.dedupeKey && savedAlbumDedupeKeys.has(currentCollageMeta.dedupeKey));
  btn.classList.toggle('is-saved', isSaved);
  lbl.textContent = isSaved ? t('保存済 ✓', 'Saved ✓') : t('記念館に保存', 'Save to Album');
}

function loadResultCollageModule() {
  if (!resultCollageModPromise) {
    resultCollageModPromise = import('./result_collage.js');
  }
  return resultCollageModPromise;
}

function closeResultCollageModal() {
  document.getElementById('result-collage-modal')?.classList.add('hidden');
}

async function refreshResultCollagePreview() {
  if (!lastFinishedSummary) return;
  const seq = ++activeCollageRenderSeq;
  const loadingEl = document.getElementById('result-collage-loading');
  const imgEl = document.getElementById('result-collage-preview-img');
  document.querySelectorAll('.collage-tpl-tab').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.collageTpl === activeCollageTemplate);
  });

  const cacheKey = `${activeCollageTemplate}:${activeCollageVariant}:${getLang()}`;
  if (collageSessionCache.has(cacheKey)) {
    const hit = collageSessionCache.get(cacheKey);
    currentCollageBlob = hit.blob;
    currentCollageDataUrl = hit.dataUrl;
    currentCollageMeta = hit.meta;
    if (imgEl) imgEl.src = hit.dataUrl;
    syncCollageSaveAlbumButton();
    loadingEl?.classList.add('hidden');
    return;
  }

  loadingEl?.classList.remove('hidden');
  try {
    const mod = await loadResultCollageModule();
    const myWonCollage = Boolean(lastFinishedSummary?.didWin);
    const isOnlineCollage = Boolean(p2p?.isOnline());
    const winTitleId = myWonCollage
      ? getEquippedTitleId()
      : (isOnlineCollage ? (p2p?.remoteTitleId || '') : '');
    const winnerTitleBadge = winTitleId ? getTitleBadgeText(winTitleId) : '';
    const winnerTitleRarity = winTitleId ? getTitleRarity(winTitleId) : 'bronze';
    const res = await mod.renderResultCollage(
      {
        ...lastFinishedSummary,
        winnerTitleBadge,
        winnerTitleRarity,
        p1AvatarImg: lastFinishedSummary?.p1AvatarImg ?? null,
        p2AvatarImg: lastFinishedSummary?.p2AvatarImg ?? null
      },
      activeCollageTemplate,
      activeCollageVariant
    );
    if (seq !== activeCollageRenderSeq) return;
    const mc = res.context || {};
    const headline = mc.spec?.mainHeadline || '';
    const dedupeKey = `${mc.stageMode || 'match'}:${activeCollageTemplate}:v${activeCollageVariant}:${hashShortKey(`${mc.winTitle}|${mc.loseTitle}|${headline}`)}`;
    const meta = {
      stageMode: mc.stageMode || lastFinishedSummary.stageMode || 'ohajiki',
      template: activeCollageTemplate,
      headline,
      kicker: mc.spec?.kickerBadge || '',
      winName: mc.winTitle || mc.winPlayer || '',
      loseName: mc.loseTitle || mc.losePlayer || '',
      didWin: Boolean(lastFinishedSummary?.didWin),
      titleBadge: mc.winnerTitleBadge || winnerTitleBadge || '',
      titleRarity: mc.winnerTitleRarity || winnerTitleRarity || 'bronze',
      dedupeKey
    };
    currentCollageBlob = res.blob;
    currentCollageDataUrl = res.dataUrl;
    currentCollageMeta = meta;
    if (imgEl && res.dataUrl) imgEl.src = res.dataUrl;
    collageSessionCache.set(cacheKey, { blob: res.blob, dataUrl: res.dataUrl, meta });
    syncCollageSaveAlbumButton();
  } catch (err) {
    console.warn('[ResultCollagePreview]', err);
    showShareToast(t('シェア画像の生成に失敗しました', 'Failed to generate share image.'));
  } finally {
    if (seq === activeCollageRenderSeq) {
      loadingEl?.classList.add('hidden');
    }
  }
}

async function openResultCollageModal() {
  if (!lastFinishedSummary) return;
  collageSessionCache.clear();
  currentCollageBlob = null;
  currentCollageDataUrl = '';
  currentCollageMeta = null;
  activeCollageVariant = 0;
  const modal = document.getElementById('result-collage-modal');
  if (!modal) return;
  applyDomTranslations(modal);
  syncCollageSaveAlbumButton();
  modal.classList.remove('hidden');
  await refreshResultCollagePreview();
}

function renderScoopAlbumGrid() {
  const listView = document.getElementById('scoop-album-list-view');
  const detailView = document.getElementById('scoop-album-detail-view');
  const grid = document.getElementById('scoop-album-grid');
  const emptyEl = document.getElementById('scoop-album-empty');
  const emptyTitle = document.getElementById('scoop-album-empty-title');
  const emptyDesc = document.getElementById('scoop-album-empty-desc');
  const badgeEl = document.getElementById('scoop-album-count-badge');
  if (!grid || !listView || !detailView) return;

  listView.classList.remove('hidden');
  detailView.classList.add('hidden');
  activeAlbumDetailEntry = null;

  const ratio = `${albumEntriesCache.length} / ${MAX_ALBUM_ITEMS}`;
  if (badgeEl) badgeEl.textContent = ratio;
  const miniEl = document.getElementById('customize-album-count');
  if (miniEl) miniEl.textContent = ratio;

  document.querySelectorAll('.scoop-album-tab').forEach((tab) => {
    tab.classList.toggle('is-selected', (tab.dataset.albumTpl || 'all') === activeAlbumTplFilter);
  });

  const filtered = activeAlbumTplFilter === 'all'
    ? albumEntriesCache
    : albumEntriesCache.filter((e) => e.template === activeAlbumTplFilter);

  grid.textContent = '';
  if (filtered.length === 0) {
    emptyEl?.classList.remove('hidden');
    if (emptyTitle) {
      emptyTitle.textContent = albumEntriesCache.length === 0
        ? t('まだ保存されたスクープがありません', 'No saved scoops yet')
        : t('この構図のスクープはまだありません', 'No scoops in this layout yet');
    }
    if (emptyDesc) {
      emptyDesc.textContent = albumEntriesCache.length === 0
        ? t('決着後の「決着スクープ画像」から保存すると、ここに最大24枚コレクションできます。', 'Save up to 24 favorite scoops from the Match Scoop modal after any battle.')
        : t('「すべて」タブに切り替えるか、別の構図を保存しよう！', 'Switch to All or save a scoop in this layout.');
    }
    return;
  }
  emptyEl?.classList.add('hidden');

  for (const entry of filtered) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'scoop-card';

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'scoop-card-thumb-wrap';
    const img = document.createElement('img');
    img.className = 'scoop-card-thumb';
    img.src = entry.thumbDataUrl || entry.dataUrl;
    img.alt = entry.headline || getAlbumModeLabel(entry.stageMode);
    img.draggable = false;

    const tplChip = document.createElement('span');
    tplChip.className = 'scoop-card-tpl-chip';
    tplChip.textContent = getAlbumTemplateLabel(entry.template);

    const winChip = document.createElement('span');
    winChip.className = entry.didWin ? 'scoop-card-win-chip' : 'scoop-card-win-chip is-lose';
    winChip.textContent = entry.didWin ? 'WIN' : 'LOSE';

    thumbWrap.appendChild(img);
    thumbWrap.appendChild(tplChip);
    thumbWrap.appendChild(winChip);

    const body = document.createElement('div');
    body.className = 'scoop-card-body';
    const head = document.createElement('strong');
    head.className = 'scoop-card-headline';
    head.textContent = entry.headline || `${entry.winName || 'P1'} vs ${entry.loseName || 'CPU'}`;
    const meta = document.createElement('small');
    meta.className = 'scoop-card-meta';
    meta.textContent = `${getAlbumModeLabel(entry.stageMode)} · ${formatAlbumDate(entry.createdAt, false)}`;

    body.appendChild(head);
    body.appendChild(meta);
    card.appendChild(thumbWrap);
    card.appendChild(body);
    card.addEventListener('click', () => {
      playSE('cursor', 0.55);
      openScoopDetailView(entry);
    });
    grid.appendChild(card);
  }
}

function openScoopDetailView(entry) {
  if (!entry) return;
  activeAlbumDetailEntry = entry;
  document.getElementById('scoop-album-list-view')?.classList.add('hidden');
  document.getElementById('scoop-album-detail-view')?.classList.remove('hidden');
  document.getElementById('scoop-detail-delete-confirm')?.classList.add('hidden');
  document.getElementById('btn-album-detail-delete')?.classList.remove('hidden');

  const imgEl = document.getElementById('scoop-album-detail-img');
  if (imgEl) imgEl.src = entry.dataUrl;
  const metaPill = document.getElementById('scoop-detail-meta-pill');
  if (metaPill) metaPill.textContent = `${getAlbumTemplateLabel(entry.template)} · ${formatAlbumDate(entry.createdAt)}`;
  const headlineEl = document.getElementById('scoop-detail-headline');
  if (headlineEl) headlineEl.textContent = entry.headline || getAlbumModeLabel(entry.stageMode);
  const matchupEl = document.getElementById('scoop-detail-matchup');
  if (matchupEl) {
    const resTxt = entry.didWin ? 'WIN' : 'LOSE';
    matchupEl.textContent = `${getAlbumModeLabel(entry.stageMode)} ｜ ${entry.winName || 'P1'} vs ${entry.loseName || 'CPU'} (${resTxt})`;
  }
  const titleEl = document.getElementById('scoop-detail-title-badge');
  if (titleEl) {
    if (entry.titleBadge) {
      titleEl.textContent = entry.titleBadge;
      titleEl.dataset.rarity = entry.titleRarity || 'bronze';
      titleEl.classList.remove('hidden');
    } else {
      titleEl.textContent = '';
      titleEl.classList.add('hidden');
    }
  }
}

async function openScoopAlbumModal() {
  const modal = document.getElementById('scoop-album-modal');
  if (!modal) return;
  trackAnalyticsEvent('result_share', { action: 'album_open', game: selectedGame, lang: getLang() });
  applyDomTranslations(modal);
  albumEntriesCache = await listScoops();
  for (const e of albumEntriesCache) {
    if (e.dedupeKey) savedAlbumDedupeKeys.add(e.dedupeKey);
  }
  activeAlbumTplFilter = 'all';
  renderScoopAlbumGrid();
  modal.classList.remove('hidden');
  resetModalScroll(modal);
}

function closeScoopAlbumModal() {
  document.getElementById('scoop-album-modal')?.classList.add('hidden');
  activeAlbumDetailEntry = null;
}

function triggerSavedBlobDownload(blob, filename) {
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 6000);
  return true;
}

document.getElementById('btn-collage-save-album')?.addEventListener('click', async () => {
  if (!lastFinishedSummary) return;
  if (!currentCollageDataUrl || !currentCollageMeta) await refreshResultCollagePreview();
  if (!currentCollageDataUrl || !currentCollageMeta) return;
  const res = await saveScoopEntry({
    ...currentCollageMeta,
    dataUrl: currentCollageDataUrl
  });
  if (res.ok) {
    savedAlbumDedupeKeys.add(currentCollageMeta.dedupeKey);
    syncCollageSaveAlbumButton();
    await syncAlbumSummaryBadges();
    trackAnalyticsEvent('result_share', { action: 'album_save', game: currentCollageMeta.stageMode, lang: getLang() });
    if (res.duplicate) {
      showShareToast(t('このスクープは記念館に保存済みです！', 'This scoop is already in your album!'));
    } else {
      playSE('confirm_big', 0.65);
      showShareToast(t(`決着スクープ記念館に保存しました！（${res.count}/${res.max}）`, `Saved to Scoop Album! (${res.count}/${res.max})`));
    }
    return;
  }
  if (res.reason === 'full') {
    showShareToast(t(`記念館がいっぱいです（最大${MAX_ALBUM_ITEMS}枚）。不要な画像を1枚削除してください。`, `Album is full (${MAX_ALBUM_ITEMS} max). Delete one to save more.`));
    return;
  }
  showShareToast(t('記念館への保存に失敗しました', 'Failed to save to album.'));
});

document.getElementById('btn-collage-open-album')?.addEventListener('click', () => {
  openScoopAlbumModal();
});
document.getElementById('btn-custom-open-album')?.addEventListener('click', () => {
  closeCustomizeModal();
  openScoopAlbumModal();
});
document.getElementById('btn-close-scoop-album')?.addEventListener('click', closeScoopAlbumModal);
document.getElementById('scoop-album-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'scoop-album-modal') closeScoopAlbumModal();
});
document.getElementById('btn-album-back-list')?.addEventListener('click', () => {
  playSE('cursor', 0.45);
  renderScoopAlbumGrid();
});
document.querySelectorAll('.scoop-album-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    activeAlbumTplFilter = tab.dataset.albumTpl || 'all';
    playSE('cursor', 0.5);
    renderScoopAlbumGrid();
  });
});

document.getElementById('btn-album-detail-download')?.addEventListener('click', () => {
  if (!activeAlbumDetailEntry) return;
  const blob = dataUrlToBlob(activeAlbumDetailEntry.dataUrl);
  const ok = triggerSavedBlobDownload(blob, createScoopFilename(activeAlbumDetailEntry));
  trackAnalyticsEvent('result_share', { action: 'album_download', game: activeAlbumDetailEntry.stageMode, lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  if (ok) showShareToast(t('画像を保存しました！', 'Image saved!'));
});

document.getElementById('btn-album-detail-share')?.addEventListener('click', async () => {
  if (!activeAlbumDetailEntry) return;
  const blob = dataUrlToBlob(activeAlbumDetailEntry.dataUrl);
  if (!blob) return;
  const fname = createScoopFilename(activeAlbumDetailEntry);
  const file = new File([blob], fname, { type: blob.type || 'image/jpeg' });
  const shareUrl = isEn() ? 'https://human-toybox.pages.dev/en/' : 'https://human-toybox.pages.dev/';
  const text = activeAlbumDetailEntry.headline
    ? `${activeAlbumDetailEntry.headline} #HUMANTOYBOX`
    : 'HUMAN TOYBOX';
  trackAnalyticsEvent('result_share', { action: 'album_share', game: activeAlbumDetailEntry.stageMode, lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  try {
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: 'HUMAN TOYBOX', text, url: shareUrl, files: [file] });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  if (triggerSavedBlobDownload(blob, fname)) {
    showShareToast(t('画像を保存しました！そのまま添付して送れます！', 'Image saved! Ready to send to friends!'));
  }
});

document.getElementById('btn-album-detail-x')?.addEventListener('click', () => {
  if (!activeAlbumDetailEntry) return;
  const blob = dataUrlToBlob(activeAlbumDetailEntry.dataUrl);
  triggerSavedBlobDownload(blob, createScoopFilename(activeAlbumDetailEntry));
  const lang = getLang();
  const shareUrl = lang === 'en' ? 'https://human-toybox.pages.dev/en/' : 'https://human-toybox.pages.dev/';
  const msg = activeAlbumDetailEntry.headline
    ? (lang === 'en'
      ? `${activeAlbumDetailEntry.headline}\nTurn any photo or PNG into a chaotic physics fighter in 2s!`
      : `${activeAlbumDetailEntry.headline}\n自分の写真・立ち絵が2秒で物理大乱闘する無料バカゲー『HUMAN TOYBOX』！`)
    : (lang === 'en' ? 'Check out this chaotic match scoop in HUMAN TOYBOX!' : '無料バカゲー『HUMAN TOYBOX』の決着スクープ！');
  trackAnalyticsEvent('result_share', { action: 'album_x_post', game: activeAlbumDetailEntry.stageMode, lang });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  window.open(buildXShareUrl(msg, shareUrl, lang), '_blank', 'noopener');
  showShareToast(t('画像を保存しました！開いたX投稿画面に添付してポストしよう！', 'Image saved! Attach it to your X post!'));
});

document.getElementById('btn-album-detail-delete')?.addEventListener('click', () => {
  document.getElementById('btn-album-detail-delete')?.classList.add('hidden');
  document.getElementById('scoop-detail-delete-confirm')?.classList.remove('hidden');
});
document.getElementById('btn-album-detail-delete-no')?.addEventListener('click', () => {
  document.getElementById('scoop-detail-delete-confirm')?.classList.add('hidden');
  document.getElementById('btn-album-detail-delete')?.classList.remove('hidden');
});
document.getElementById('btn-album-detail-delete-yes')?.addEventListener('click', async () => {
  if (!activeAlbumDetailEntry) return;
  const target = activeAlbumDetailEntry;
  const ok = await deleteScoopEntry(target.id);
  if (ok) {
    if (target.dedupeKey) savedAlbumDedupeKeys.delete(target.dedupeKey);
    albumEntriesCache = albumEntriesCache.filter((e) => e.id !== target.id);
    await syncAlbumSummaryBadges();
    syncCollageSaveAlbumButton();
    playSE('cancel', 0.55);
    showShareToast(t('記念館から削除しました', 'Deleted from album'));
    renderScoopAlbumGrid();
  }
});

syncAlbumSummaryBadges();

// =========================================================================
// Phase 1-C: H-1グランプリ 1人専用 段位認定＆認定証モーダル
// =========================================================================
let currentGpCertBlob = null;
let currentGpCertDataUrl = '';
let currentGpCertDedupeKey = '';
let gpCertRenderSeq = 0;

function syncGpRankPrepUI() {
  const box = document.getElementById('gp-rank-status-box');
  if (!box) return;
  const isSoloPrep = playMode === 'single';
  box.classList.toggle('hidden', !isSoloPrep);
  if (!isSoloPrep) return;

  const info = getGpRankViewInfo();
  const chip = document.getElementById('gp-prep-rank-chip');
  const ptEl = document.getElementById('gp-prep-rank-pt');
  const fillEl = document.getElementById('gp-prep-rank-fill');
  const nextEl = document.getElementById('gp-prep-rank-next');
  if (chip) {
    chip.textContent = info.rankName;
    chip.dataset.rarity = info.rarity || 'bronze';
  }
  if (ptEl) ptEl.textContent = `${info.points} pt`;
  if (fillEl) fillEl.style.width = `${info.progressPct}%`;
  if (nextEl) {
    nextEl.textContent = info.isMaxRank
      ? t('最高段位「皆伝」到達！', 'Supreme Rank "Kaiden" Reached!')
      : t(`${info.nextRankName}まであと ${info.remainPt} pt`, `${info.remainPt} pt to ${info.nextRankName}`);
  }
}

function renderGpAssessmentBanner(info) {
  const box = document.getElementById('gp-cert-assessment-box');
  const headEl = document.getElementById('gp-cert-assessment-headline');
  const detEl = document.getElementById('gp-cert-assessment-detail');
  if (!box || !headEl || !detEl) return;
  const as = info.lastAssessment;
  if (!as) {
    box.classList.add('hidden');
    return;
  }
  const sign = as.deltaPt > 0 ? `+${as.deltaPt}` : `${as.deltaPt}`;
  const newTier = getTierByIdx(as.newTierIdx);
  const rankLbl = isEn() ? newTier.en : newTier.ja;
  box.classList.toggle('is-penalty', as.deltaPt < 0);

  if (as.promoted) {
    headEl.textContent = t(
      `昇段認定！「${rankLbl}」へ昇段しました！（${sign} pt）`,
      `Promoted to "${rankLbl}"! (${sign} pt)`
    );
  } else if (as.floorProtected) {
    headEl.textContent = t(
      `直近査定：${sign} pt（${rankLbl} フロア保護により降段なし）`,
      `Last Run: ${sign} pt (${rankLbl} floor protected — no demotion)`
    );
  } else {
    headEl.textContent = t(
      `直近査定：${sign} pt（${as.wins}/${as.totalStages}勝・現在 ${rankLbl}）`,
      `Last Run: ${sign} pt (${as.wins}/${as.totalStages}W · Current: ${rankLbl})`
    );
  }

  const diffLabel = as.difficulty === 'strong'
    ? t('つよい', 'Hard')
    : (as.difficulty === 'weak' ? t('よわい', 'Easy') : t('ふつう', 'Normal'));
  const courseLabel = as.course === '5' ? t('全5種目', '5-Event') : t('厳選3種目', '3-Event');
  if (as.didWinGp || as.deltaPt > 0) {
    detEl.textContent = t(
      `内訳：${courseLabel} / CPU:${diffLabel}(×${as.diffMult}) / 基本+${as.basePt}pt / 試合内容+${as.perfPt}pt`,
      `Breakdown: ${courseLabel} / CPU:${diffLabel}(x${as.diffMult}) / Base +${as.basePt} / Performance +${as.perfPt}`
    );
  } else {
    detEl.textContent = t(
      `内訳：${courseLabel}（CPU:${diffLabel}）総合敗北減点 ※一度到達した段位からは降段しません`,
      `Breakdown: ${courseLabel} (CPU:${diffLabel}) tournament loss penalty *Never demotes below current rank`
    );
  }
  box.classList.remove('hidden');
}

function syncGpCertSaveAlbumBtn() {
  const btn = document.getElementById('btn-gp-cert-save-album');
  const lbl = document.getElementById('btn-gp-cert-save-album-label');
  if (!btn || !lbl) return;
  const saved = Boolean(currentGpCertDedupeKey && savedAlbumDedupeKeys.has(currentGpCertDedupeKey));
  btn.classList.toggle('is-saved', saved);
  lbl.textContent = saved ? t('保存済 ✓', 'Saved ✓') : t('記念館に保存', 'Save to Album');
}

async function openGpCertModal() {
  const modal = document.getElementById('gp-cert-modal');
  if (!modal) return;
  applyDomTranslations(modal);
  const info = getGpRankViewInfo();
  const badge = document.getElementById('gp-cert-tier-badge');
  if (badge) {
    badge.textContent = (isEn() && info.rankName.length >= 8)
      ? `${info.points} pt`
      : `${info.rankName} · ${info.points}pt`;
  }
  renderGpAssessmentBanner(info);

  currentGpCertBlob = null;
  currentGpCertDataUrl = '';
  const fighter = getP1Fighter();
  const eqId = getEquippedTitleId();
  const eqBadge = eqId ? getTitleBadgeText(eqId) : '';
  currentGpCertDedupeKey = `grandprix:cert:${info.tierId}:pt${info.points}:${hashShortKey(`${userNames.p1}|${fighter?.title || ''}|${getLang()}`)}`;
  syncGpCertSaveAlbumBtn();

  const loadingEl = document.getElementById('gp-cert-loading');
  const imgEl = document.getElementById('gp-cert-preview-img');
  loadingEl?.classList.remove('hidden');
  modal.classList.remove('hidden');
  resetModalScroll(modal);

  const seq = ++gpCertRenderSeq;
  try {
    const res = await renderGpCertificate({
      playerName: userNames.p1,
      fighter,
      equippedTitle: eqBadge
    });
    if (seq !== gpCertRenderSeq) return;
    currentGpCertBlob = res.blob;
    currentGpCertDataUrl = res.dataUrl;
    if (imgEl && res.dataUrl) imgEl.src = res.dataUrl;
  } catch (err) {
    console.warn('[GpCertRender]', err);
    showShareToast(t('認定証の生成に失敗しました', 'Failed to generate certificate.'));
  } finally {
    if (seq === gpCertRenderSeq) loadingEl?.classList.add('hidden');
  }
}

function closeGpCertModal() {
  document.getElementById('gp-cert-modal')?.classList.add('hidden');
}

document.getElementById('btn-prep-open-gp-cert')?.addEventListener('click', () => {
  playSE('cursor', 0.55);
  openGpCertModal();
});
document.getElementById('btn-ko-open-gp-cert')?.addEventListener('click', () => {
  playSE('confirm_big', 0.65);
  openGpCertModal();
});
document.getElementById('btn-close-gp-cert')?.addEventListener('click', closeGpCertModal);
document.getElementById('gp-cert-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'gp-cert-modal') closeGpCertModal();
});

document.getElementById('btn-gp-cert-download')?.addEventListener('click', () => {
  if (!currentGpCertBlob) return;
  const info = getGpRankViewInfo();
  const ok = triggerSavedBlobDownload(currentGpCertBlob, `human-toybox-h1-cert-${info.tierId}-${Date.now()}.jpg`);
  trackAnalyticsEvent('result_share', { action: 'gp_cert_download', game: 'grandprix', lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  if (ok) showShareToast(t('H-1段位認定証を保存しました！', 'H-1 Rank Certificate saved!'));
});

document.getElementById('btn-gp-cert-share')?.addEventListener('click', async () => {
  if (!currentGpCertBlob) return;
  const info = getGpRankViewInfo();
  const fname = `human-toybox-h1-cert-${info.tierId}.jpg`;
  const file = new File([currentGpCertBlob], fname, { type: 'image/jpeg' });
  const shareUrl = isEn() ? 'https://human-toybox.pages.dev/en/' : 'https://human-toybox.pages.dev/';
  const text = isEn()
    ? `Certified as 【${info.rankName}】 in HUMAN TOYBOX Solo H-1 Grand Prix!`
    : `『HUMAN TOYBOX』H-1グランプリ段位認定【${info.rankName}】（${info.points}pt）！`;
  trackAnalyticsEvent('result_share', { action: 'gp_cert_share', game: 'grandprix', lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  try {
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: 'HUMAN TOYBOX', text, url: shareUrl, files: [file] });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  if (triggerSavedBlobDownload(currentGpCertBlob, fname)) {
    showShareToast(t('認定証を保存しました！そのまま添付して送れます！', 'Certificate saved! Ready to share!'));
  }
});

document.getElementById('btn-gp-cert-x')?.addEventListener('click', () => {
  if (!currentGpCertBlob) return;
  const info = getGpRankViewInfo();
  triggerSavedBlobDownload(currentGpCertBlob, `human-toybox-h1-cert-${info.tierId}-${Date.now()}.jpg`);
  trackAnalyticsEvent('result_share', { action: 'gp_cert_x_post', game: 'grandprix', lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  window.open(buildGpCertXPostUrl(info), '_blank', 'noopener');
  showShareToast(t('認定証を保存しました！開いたX投稿画面に添付してポストしよう！', 'Certificate saved! Attach it to your X post!'));
});

document.getElementById('btn-gp-cert-save-album')?.addEventListener('click', async () => {
  if (!currentGpCertDataUrl) return;
  const info = getGpRankViewInfo();
  const res = await saveScoopEntry({
    stageMode: 'grandprix',
    template: 'podium',
    headline: t(`H-1段位認定証【${info.rankName}】（${info.points}pt）`, `H-1 Certificate [${info.rankName}] (${info.points}pt)`),
    kicker: 'H-1 CERT',
    winName: userNames.p1 || t('プレイヤー1', 'Player 1'),
    loseName: 'H-1 GP',
    didWin: true,
    titleBadge: info.rankName,
    titleRarity: info.rarity || 'bronze',
    dedupeKey: currentGpCertDedupeKey,
    dataUrl: currentGpCertDataUrl
  });
  if (res.ok) {
    savedAlbumDedupeKeys.add(currentGpCertDedupeKey);
    syncGpCertSaveAlbumBtn();
    await syncAlbumSummaryBadges();
    if (res.duplicate) {
      showShareToast(t('この認定証は記念館に保存済みです！', 'This certificate is already saved in your album!'));
    } else {
      playSE('confirm_big', 0.65);
      showShareToast(t(`認定証を決着スクープ記念館に保存しました！（${res.count}/${res.max}）`, `Saved certificate to Scoop Album! (${res.count}/${res.max})`));
    }
    return;
  }
  if (res.reason === 'full') {
    showShareToast(t(`記念館がいっぱいです（最大${MAX_ALBUM_ITEMS}枚）。`, `Album is full (${MAX_ALBUM_ITEMS} max).`));
  }
});

document.getElementById('btn-gp-cert-open-titles')?.addEventListener('click', () => {
  closeGpCertModal();
  openTitlesModal();
});

evaluateAndUnlockTitles({ type: 'gp_rank_sync', tierIdx: getGpRankViewInfo().tierIdx });
syncTitlesSummaryBadges();
syncGpRankPrepUI();

document.getElementById('btn-save-result-card').addEventListener('click', () => {
  if (!lastFinishedSummary) return;
  trackAnalyticsEvent('result_share', { action: 'collage_modal_open', game: lastFinishedSummary?.stageMode || selectedGame, lang: getLang() });
  openResultCollageModal();
});

document.querySelectorAll('.collage-tpl-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const nextTpl = tab.dataset.collageTpl || 'news';
    if (nextTpl === activeCollageTemplate && currentCollageBlob) return;
    activeCollageTemplate = nextTpl;
    playSE('cursor', 0.6);
    refreshResultCollagePreview();
  });
});

document.getElementById('btn-collage-reroll')?.addEventListener('click', () => {
  activeCollageVariant = (activeCollageVariant + 1) % 3;
  refreshResultCollagePreview();
});

document.getElementById('btn-collage-download')?.addEventListener('click', async () => {
  if (!lastFinishedSummary) return;
  if (!currentCollageBlob) await refreshResultCollagePreview();
  const mod = await loadResultCollageModule();
  const ok = mod.triggerCollageDownload(currentCollageBlob, activeCollageTemplate, lastFinishedSummary.stageMode || 'ohajiki');
  trackAnalyticsEvent('result_share', { action: `collage_save_${activeCollageTemplate}`, game: lastFinishedSummary?.stageMode || selectedGame, lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  if (ok) {
    showShareToast(t('決着スクープ画像を保存しました！SNSやLINEでシェアしよう！', 'Match scoop image saved! Share it with friends!'));
  }
});

document.getElementById('btn-collage-share')?.addEventListener('click', async () => {
  if (!lastFinishedSummary) return;
  if (!currentCollageBlob) await refreshResultCollagePreview();
  const mod = await loadResultCollageModule();
  trackAnalyticsEvent('result_share', { action: `collage_share_${activeCollageTemplate}`, game: lastFinishedSummary?.stageMode || selectedGame, lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  const res = await mod.shareOrDownloadCollage(currentCollageBlob, lastFinishedSummary, activeCollageTemplate);
  if (res.ok && res.mode === 'download') {
    showShareToast(t('決着スクープ画像を保存しました！そのまま添付して送れます！', 'Image saved! Ready to send to friends!'));
  }
});

document.getElementById('btn-collage-x-post')?.addEventListener('click', async () => {
  if (!lastFinishedSummary) return;
  if (!currentCollageBlob) await refreshResultCollagePreview();
  const mod = await loadResultCollageModule();
  mod.triggerCollageDownload(currentCollageBlob, activeCollageTemplate, lastFinishedSummary.stageMode || 'ohajiki');
  trackAnalyticsEvent('result_share', { action: `collage_x_${activeCollageTemplate}`, game: lastFinishedSummary?.stageMode || selectedGame, lang: getLang() });
  notifyNewTitles(evaluateAndUnlockTitles({ type: 'collage_share' }).newlyUnlocked);
  window.open(mod.buildCollageXPostUrl(lastFinishedSummary, getLang()), '_blank', 'noopener');
  showShareToast(t('画像を保存しました！開いたX投稿画面に添付してポストしよう！', 'Image saved! Attach it to your X post!'));
});

document.getElementById('btn-close-result-collage')?.addEventListener('click', closeResultCollageModal);
document.getElementById('result-collage-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'result-collage-modal') closeResultCollageModal();
});

document.getElementById('btn-ohajiki-sp').addEventListener('click', () => {
  if (activeGame?.toggleSpArmed) {
    activeGame.toggleSpArmed();
  }
});

document.getElementById('btn-tower-stamp-toggle')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const tray = document.getElementById('tower-stamp-tray');
  if (!tray) return;
  const willOpen = tray.classList.contains('hidden');
  playSE('cursor', 0.55);
  setTowerStampTrayOpen(willOpen);
});

document.querySelectorAll('.emote-stamp-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!activeGame?.triggerEmote) return;
    const isOnline = playMode === 'multi' && p2p.isOnline();
    const isLocal2P = false;
    let actor = 'p1';
    if (isOnline) {
      actor = p2p.role === 'host' ? 'p1' : 'p2';
    } else if (isLocal2P && (activeGame.turn === 'p2' || activeGame.turnOwner === 'p2')) {
      actor = 'p2';
    }
    activeGame.triggerEmote(actor, btn.dataset.icon, btn.dataset.text, false);
    if (activeBattleStageMode === 'ragdoll' && btn.closest('#tower-stamp-tray')) {
      setTowerStampTrayOpen(false);
    }
  });
});
function teardownActiveBattleSession() {
  clearReadyTimers();
  settingsSnapshotBeforeOpen = null;
  gpActive = false;
  gpStageIdx = 0;
  gpWins = 0;
  activeBattleStageMode = null;
  setBgmIntensity('normal');
  battleShaderFX.clear();
  updateTowerStampFabLayout({ visible: false });
  [
    'ko-overlay',
    'battle-launch-transition',
    'settings-modal',
    'quit-match-confirm-modal',
    'context-help-modal',
    'guide-modal',
    'ragdoll-layout-editor-modal'
  ].forEach((id) => document.getElementById(id)?.classList.add('hidden'));
  try {
    window.screen?.orientation?.unlock?.();
  } catch (_) { /* ignore */ }
  if (activeGame) {
    activeGame.destroy();
    activeGame = null;
  }
}

function exitBattleToPrep(opts = {}) {
  teardownActiveBattleSession();
  showScreen('screen-game-prep');
  renderGamePrepScreen();
  if (!opts?.fromHostSync && isOnlineHost()) {
    broadcastHostLobbyState('prep', { abortedMidMatch: Boolean(opts?.abortedMidMatch) });
  }
}

function leaveOnlineRoomFromBattle() {
  suppressDisconnectBattleRedirect = true;
  try {
    p2p.disconnect();
  } finally {
    suppressDisconnectBattleRedirect = false;
  }
  teardownActiveBattleSession();
  onlineGuestReady = false;
  document.getElementById('remote-fighter-box')?.classList.add('hidden');
  syncOnlineShareLabels();
  syncOnlineRoleControlsUI();
  updateLobbyCounts();
  showScreen('screen-lobby');
  playSE('cancel', 0.75);
  showShareToast(t('オンラインルームから退出しました', 'Left the online room.'));
}

document.getElementById('btn-back-prep').addEventListener('click', () => exitBattleToPrep());
document.getElementById('btn-settings-quit-match')?.addEventListener('click', () => {
  syncBattleQuitControlsUI();
  document.getElementById('quit-match-confirm-modal')?.classList.remove('hidden');
  syncBattlePauseState();
});
document.getElementById('btn-settings-battle-help')?.addEventListener('click', () => {
  document.getElementById('settings-modal')?.classList.add('hidden');
  openContextHelp('prep_game');
});
document.getElementById('btn-confirm-quit-no')?.addEventListener('click', () => {
  document.getElementById('quit-match-confirm-modal')?.classList.add('hidden');
  syncBattlePauseState();
});
document.getElementById('btn-confirm-quit-yes')?.addEventListener('click', () => {
  document.getElementById('quit-match-confirm-modal')?.classList.add('hidden');
  document.getElementById('settings-modal')?.classList.add('hidden');
  if (isOnlineGuest()) {
    leaveOnlineRoomFromBattle();
    return;
  }
  exitBattleToPrep({ abortedMidMatch: true });
});
document.getElementById('quit-match-confirm-modal')?.addEventListener('click', (e) => {
  if (e.target.id === 'quit-match-confirm-modal') {
    e.target.classList.add('hidden');
    syncBattlePauseState();
  }
});

function attachHoldRepeatButton(id, actionFn, repeatMs = 68) {
  const el = document.getElementById(id);
  if (!el) return;
  let holdDelay = null;
  let holdInterval = null;
  const stopHold = () => {
    if (holdDelay) { clearTimeout(holdDelay); holdDelay = null; }
    if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (isBattleBlockingModalOpen()) return;
    stopHold();
    actionFn();
    holdDelay = setTimeout(() => {
      holdInterval = setInterval(() => {
        if (!document.getElementById('screen-battle')?.classList.contains('active') || isBattleBlockingModalOpen() || !el.offsetParent) {
          stopHold();
          return;
        }
        actionFn();
      }, repeatMs);
    }, 210);
  });
  ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((evName) => {
    el.addEventListener(evName, stopHold);
  });
  window.addEventListener('blur', stopHold);
}
attachHoldRepeatButton('btn-rot-left', () => activeGame?.rotateLeft?.(), 110);
attachHoldRepeatButton('btn-rot-right', () => activeGame?.rotateRight?.(), 110);
document.getElementById('btn-tower-drop').addEventListener('click', () => activeGame?.dropCurrentHuman?.());

function bindInstantActionButton(id, fn) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (el.disabled) return;
    e.preventDefault();
    fn();
  });
}
// 単押し（パンチ／キック）と長押し離し（跳びアッパー／投げ）＋極太チャージリング＆無防備タメ姿勢バインディング！
// ※溜め行動（投げ・跳びアッパー等）の実行中に長押ししても、行動が完全に終わるまでゲージは一切溜まらず、
//   行動終了後にニュートラルへ戻った瞬間から初めて0%→100%のチャージが開始される！
function bindTapOrHoldActionButton(id, onTap, onChargeStart, onChargeRelease, onChargeCancel, holdMs = 210, canChargeFn = null) {
  const el = document.getElementById(id);
  if (!el) return;
  let activePointerId = null;
  let holdTimer = null;
  let waitPollId = null;
  let clearIconTimer = null;
  let isCharged = false;
  let isChargingNow = false;

  const canStartChargingNow = () => (typeof canChargeFn === 'function' ? Boolean(canChargeFn()) : true);

  const stopWaitPoll = () => {
    if (waitPollId) {
      cancelAnimationFrame(waitPollId);
      waitPollId = null;
    }
  };

  const resetChargeVisual = (keepHoldIconMs = 0) => {
    stopWaitPoll();
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    isChargingNow = false;
    el.classList.remove('is-charging');
    if (keepHoldIconMs > 0) {
      if (clearIconTimer) clearTimeout(clearIconTimer);
      clearIconTimer = setTimeout(() => {
        el.classList.remove('is-hold-charged');
      }, keepHoldIconMs);
    } else {
      el.classList.remove('is-hold-charged');
    }
  };

  const beginChargePhase = () => {
    if (activePointerId === null || isCharged || isChargingNow) return;
    isChargingNow = true;
    el.classList.remove('is-hold-charged');
    el.classList.remove('is-charging');
    void el.offsetWidth; // リフローしてチャージリングを0%から開始
    el.classList.add('is-charging');
    holdTimer = setTimeout(() => {
      holdTimer = null;
      isChargingNow = false;
      if (activePointerId === null || isBattleBlockingModalOpen() || !document.getElementById('screen-battle')?.classList.contains('active')) {
        resetChargeVisual(0);
        return;
      }
      if (!canStartChargingNow()) {
        // チャージ途中で被弾・スタン等した場合はキャンセルし、再び動けるようになるまで待機
        el.classList.remove('is-charging');
        scheduleWaitUntilChargeable();
        return;
      }
      isCharged = true;
      el.classList.remove('is-charging');
      el.classList.add('is-hold-charged');
      // 長押し成立：無防備タメ姿勢へ入り、ボタンを離した瞬間に発動！
      onChargeStart?.();
    }, holdMs);
  };

  const scheduleWaitUntilChargeable = () => {
    stopWaitPoll();
    const tick = () => {
      waitPollId = null;
      if (activePointerId === null || isCharged) return;
      if (isBattleBlockingModalOpen() || !document.getElementById('screen-battle')?.classList.contains('active')) {
        resetChargeVisual(0);
        return;
      }
      if (canStartChargingNow()) {
        beginChargePhase();
      } else {
        waitPollId = requestAnimationFrame(tick);
      }
    };
    waitPollId = requestAnimationFrame(tick);
  };

  const beginPress = (sourceId) => {
    if (el.disabled || isBattleBlockingModalOpen()) return;
    if (activePointerId !== null) return;
    if (clearIconTimer) { clearTimeout(clearIconTimer); clearIconTimer = null; }
    stopWaitPoll();
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    activePointerId = sourceId;
    isCharged = false;
    isChargingNow = false;
    el.classList.remove('is-hold-charged');
    el.classList.remove('is-charging');
    if (canStartChargingNow()) {
      beginChargePhase();
    } else {
      // 溜め行動の実行中（投げ・跳びアッパー動作中など）は行動が終わるまでゲージを一切溜めない！
      scheduleWaitUntilChargeable();
    }
  };

  const finishPress = (sourceId, isCancel = false) => {
    if (activePointerId === null) return;
    if (sourceId !== null && sourceId !== undefined && activePointerId !== sourceId) return;
    activePointerId = null;
    stopWaitPoll();
    if (isCancel || isBattleBlockingModalOpen()) {
      if (isCharged) onChargeCancel?.();
      isCharged = false;
      resetChargeVisual(0);
      return;
    }
    if (isCharged) {
      isCharged = false;
      resetChargeVisual(260);
      onChargeRelease?.();
    } else {
      resetChargeVisual(0);
      onTap?.();
    }
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (el.disabled || isBattleBlockingModalOpen()) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    beginPress(e.pointerId);
  });

  el.addEventListener('pointerup', (e) => finishPress(e.pointerId, false));
  el.addEventListener('pointercancel', (e) => finishPress(e.pointerId, true));
  el.addEventListener('lostpointercapture', (e) => finishPress(e.pointerId, true));

  return { pressStart: beginPress, pressEnd: finishPress };
}

const ragPunchCtrl = bindTapOrHoldActionButton(
  'btn-rag-punch',
  () => activeGame?.actionPunch?.(),
  () => activeGame?.actionChargeStart?.('upper'),
  () => activeGame?.actionChargeRelease?.('upper'),
  () => activeGame?.actionChargeCancel?.(),
  260,
  () => (activeGame?.canChargeAction ? activeGame.canChargeAction() : true)
);
const ragKickCtrl = bindTapOrHoldActionButton(
  'btn-rag-kick',
  () => activeGame?.actionKick?.(),
  () => activeGame?.actionChargeStart?.('throw'),
  () => activeGame?.actionChargeRelease?.('throw'),
  () => activeGame?.actionChargeCancel?.(),
  260,
  () => (activeGame?.canChargeAction ? activeGame.canChargeAction() : true)
);
(() => {
  const gBtn = document.getElementById('btn-rag-guard');
  if (!gBtn) return;
  let activeGuardPointerId = null;
  gBtn.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (gBtn.disabled || isBattleBlockingModalOpen()) return;
    e.preventDefault();
    activeGuardPointerId = e.pointerId;
    gBtn.setPointerCapture?.(e.pointerId);
    if (activeGame?.actionGuardHold) activeGame.actionGuardHold(true);
    else activeGame?.actionGuard?.();
  });
  const endGuard = (e) => {
    if (activeGuardPointerId === null) return;
    if (e?.pointerId !== undefined && e.pointerId !== activeGuardPointerId) return;
    activeGuardPointerId = null;
    activeGame?.actionGuardHold?.(false);
  };
  gBtn.addEventListener('pointerup', endGuard);
  gBtn.addEventListener('pointercancel', endGuard);
  gBtn.addEventListener('lostpointercapture', endGuard);
})();
bindInstantActionButton('btn-rag-sp', () => activeGame?.actionSp?.());

bindInstantActionButton('btn-wh-rotl', () => activeGame?.rotateLeft?.());
bindInstantActionButton('btn-wh-rotr', () => activeGame?.rotateRight?.());
// v15.0 ドキドキしょうがいパニック スマホ案B 利き手（右寄せ／左寄せ）ワンタップ切替＆自動保存
const WH_HAND_STORAGE_KEY = 'human_toybox_wh_left_handed_v1';
function applyWallHoleHandPreference(isLeft) {
  const dock = document.getElementById('wallhole-controls');
  if (dock) dock.classList.toggle('is-left-handed', Boolean(isLeft));
  const btn = document.getElementById('btn-wh-hand-toggle');
  if (btn) btn.setAttribute('aria-pressed', isLeft ? 'true' : 'false');
}
applyWallHoleHandPreference(localStorage.getItem(WH_HAND_STORAGE_KEY) === '1');
document.getElementById('btn-wh-hand-toggle')?.addEventListener('click', () => {
  const next = localStorage.getItem(WH_HAND_STORAGE_KEY) !== '1';
  try { localStorage.setItem(WH_HAND_STORAGE_KEY, next ? '1' : '0'); } catch (_) {}
  applyWallHoleHandPreference(next);
  playSE('cursor', 0.65);
});

window.addEventListener('keydown', (e) => {
  if (!activeGame || !document.getElementById('screen-battle').classList.contains('active')) return;
  if (isBattleBlockingModalOpen()) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  // GAME 03 ぼこすかタイマンバトル：左手(A/S/D/Space)＋シングル時は右手(J/K/L/Enter)両対応！
  // ※スマホ・マウスと完全同一条件（弱/強は260ms長押し溜め→離しで跳びアッパー/強投げ。即出しバイパス禁止）
  if (activeGame.actionPunch) {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    const srcId = `key:${k}`;
    if (k === 'a' || k === 'z' || k === 'f') { ragPunchCtrl?.pressStart(srcId); return; }
    if (k === 's' || k === 'x') { ragKickCtrl?.pressStart(srcId); return; }
    if (k === 'd' || k === 'c' || k === 'w') {
      if (activeGame.actionGuardHold) activeGame.actionGuardHold(true);
      else activeGame.actionGuard();
      return;
    }
    if (e.key === ' ') { e.preventDefault(); activeGame.actionSp(); return; }
    if (activeGame.isLocal2P && activeGame.local2PAction) {
      if (k === 'j' || e.key === 'ArrowLeft' || e.key === '/') { e.preventDefault(); activeGame.local2PAction('punch'); return; }
      if (k === 'k' || e.key === 'ArrowDown') { e.preventDefault(); activeGame.local2PAction('kick'); return; }
      if (k === 'l' || e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); activeGame.local2PAction('guard'); return; }
      if (k === 'u' || e.key === 'Enter') { e.preventDefault(); activeGame.local2PAction('sp'); return; }
    } else {
      if (k === 'j' || e.key === 'ArrowLeft') { e.preventDefault(); ragPunchCtrl?.pressStart(srcId); return; }
      if (k === 'k' || e.key === 'ArrowDown') { e.preventDefault(); ragKickCtrl?.pressStart(srcId); return; }
      if (k === 'l' || e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (activeGame.actionGuardHold) activeGame.actionGuardHold(true);
        else activeGame.actionGuard();
        return;
      }
      if (k === 'i' || e.key === 'Enter') { e.preventDefault(); activeGame.actionSp(); return; }
    }
    return;
  }
  if (e.key === 'a' || e.key === 'A') {
    if (activeGame.setMoveInput) activeGame.setMoveInput(-1);
    else if (activeGame.moveLeft) activeGame.moveLeft();
    else { activeGame.jumpLeft?.(); activeGame.rotateLeft?.(); }
  }
  if (e.key === 'd' || e.key === 'D') {
    if (activeGame.setMoveInput) activeGame.setMoveInput(1);
    else if (activeGame.moveRight) activeGame.moveRight();
    else { activeGame.jumpRight?.(); activeGame.rotateRight?.(); }
  }
  if (e.key === 'q' || e.key === 'Q') { activeGame.rotateLeft?.(); }
  if (e.key === 'e' || e.key === 'E') { activeGame.rotateRight?.(); }
  if (e.key === 'w' || e.key === 'W') {
    if (activeGame.dropCurrentHuman) activeGame.rotateLeft?.();
    else if (activeGame.jump && !e.repeat) activeGame.jump();
    else activeGame.moveUp?.();
  }
  if (e.key === 's' || e.key === 'S') {
    if (activeGame.dropCurrentHuman) activeGame.rotateRight?.();
    else activeGame.moveDown?.();
  }
  // ドキドキしょうがいパニック：方向キー右手派でも自然に45°回転できる Z/X および ,/. を追加！
  if (activeGame.jump && !activeGame.dropCurrentHuman) {
    if (e.key === 'z' || e.key === 'Z' || e.key === ',') activeGame.rotateLeft?.();
    if (e.key === 'x' || e.key === 'X' || e.key === '.') activeGame.rotateRight?.();
  }
  if (e.key === 'f' || e.key === 'F') { activeGame.harisenSlap?.(); }
  if (e.key === ' ') {
    e.preventDefault();
    if (activeGame.activateSpecial) {
      document.getElementById('btn-sp')?.click();
    } else {
      activeGame.jump?.();
      activeGame.dropKick?.();
      activeGame.dropCurrentHuman?.();
    }
  }

  if (activeGame.isLocal2P && activeGame.local2PMove) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (activeGame.setMoveInput) activeGame.setMoveInput(-1, 'p2');
      else activeGame.local2PMove('left');
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (activeGame.setMoveInput) activeGame.setMoveInput(1, 'p2');
      else activeGame.local2PMove('right');
    }
    if (e.key === 'ArrowUp') { e.preventDefault(); activeGame.local2PMove('up'); }
    if (e.key === 'ArrowDown') { e.preventDefault(); activeGame.local2PMove('down'); }
    if (e.key === '/' || e.key === 'Shift') activeGame.local2PMove('harisen');
    if (e.key === 'Enter') activeGame.local2PMove('kick');
  } else if (activeGame.dropCurrentHuman) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); activeGame.moveLeft?.(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); activeGame.moveRight?.(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); activeGame.rotateLeft?.(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); activeGame.rotateRight?.(); }
    if (e.key === 'Enter') { e.preventDefault(); activeGame.dropCurrentHuman?.(); }
    if (e.key === 'z' || e.key === 'Z') { activeGame.toggleOverviewZoom?.(); }
  } else {
    if (e.key === 'ArrowLeft') {
      if (activeGame.setMoveInput) activeGame.setMoveInput(-1);
      else { activeGame.jumpLeft?.(); activeGame.rotateLeft?.(); }
    }
    if (e.key === 'ArrowRight') {
      if (activeGame.setMoveInput) activeGame.setMoveInput(1);
      else { activeGame.jumpRight?.(); activeGame.rotateRight?.(); }
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (activeGame.jump && !e.repeat) activeGame.jump();
      else activeGame.moveUp?.();
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); activeGame.moveDown?.(); }
  }
});

window.addEventListener('keyup', (e) => {
  if (activeGame?.actionPunch) {
    const k = e.key.toLowerCase();
    const srcId = `key:${k}`;
    const isP1PunchKey = k === 'a' || k === 'z' || k === 'f' || (!activeGame.isLocal2P && (k === 'j' || e.key === 'ArrowLeft'));
    const isP1KickKey = k === 's' || k === 'x' || (!activeGame.isLocal2P && (k === 'k' || e.key === 'ArrowDown'));
    if (isP1PunchKey) ragPunchCtrl?.pressEnd(srcId, false);
    if (isP1KickKey) ragKickCtrl?.pressEnd(srcId, false);
  }
  if (activeGame?.actionGuardHold) {
    const k = e.key.toLowerCase();
    const isP1GuardKey = k === 'd' || k === 'c' || k === 'w' || (!activeGame.isLocal2P && (k === 'l' || e.key === 'ArrowUp' || e.key === 'ArrowRight'));
    if (isP1GuardKey) {
      activeGame.actionGuardHold(false);
    }
  }
  if (!activeGame?.setMoveInput) return;
  if (e.key === 'a' || e.key === 'A' || e.key === 'd' || e.key === 'D') {
    activeGame.setMoveInput(0);
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (activeGame.isLocal2P) activeGame.setMoveInput(0, 'p2');
    else activeGame.setMoveInput(0);
  }
});

window.addEventListener('blur', () => {
  ragPunchCtrl?.pressEnd(null, true);
  ragKickCtrl?.pressEnd(null, true);
  activeGame?.actionGuardHold?.(false);
});

// Boot Application (+ Auto-Join Room when opened from ?room=XXXX invite link!)
(async () => {
  const bootParams = new URLSearchParams(window.location.search);
  const bootInvitedRoom = (bootParams.get('room') || '').replace(/[^0-9]/g, '').slice(0, 4);
  // Step 1-B: 初期表示から確定言語をDOMへ即時適用（英語環境で日本語がチラつかない）
  applyDomTranslations();
  applyPopularLobbyGameBadge(activePopularLobbyGame);
  fetchPopularLobbyGameFromRelay();

  // Step 2: Cookieレス・アクセス解析初期化＆初回タイトル到達計測
  initAnalytics();
  trackAnalyticsEvent('title_view', {
    lang: getLang(),
    device: detectDeviceCategory(),
    pwa: detectStandalonePwa(),
    ref_host: extractSafeReferrerHost()
  });

  // タイトル画面＆設定モーダルの言語切替ボタン連動
  document.getElementById('btn-title-lang')?.addEventListener('click', () => {
    setLang(isEn() ? 'ja' : 'en');
  });
  document.getElementById('btn-lang-ja')?.addEventListener('click', () => {
    setLang('ja');
  });
  document.getElementById('btn-lang-en')?.addEventListener('click', () => {
    setLang('en');
  });
  onLangChange((nextLang) => {
    trackAnalyticsEvent('lang_switch', { to_lang: nextLang });
    syncSettingsModalUI();
    syncSafeModeUI();
    syncOnlineShareLabels();
    syncOnlineRoleControlsUI();
    updateLobbyCounts();
    if (document.getElementById('screen-game-prep')?.classList.contains('active')) {
      renderGamePrepScreen();
    }
    if (document.getElementById('screen-deck')?.classList.contains('active')) {
      renderFullDeckScreen();
    }
    if (!document.getElementById('guide-modal')?.classList.contains('hidden')) {
      renderGuideV16();
    }
  });

  if (bootInvitedRoom.length !== 4) {
    playTitleLogoIntro();
  }

  preloadSounds();
  preloadVictoryLottie();
  deck = await loadSavedDeck();
  p1Idx = 0;
  p2Idx = Math.min(1, deck.length - 1);
  // 初回起動直後にデッキ構築完了前にオンラインルームへ入っていた場合も確実に自キャラを送信同期する
  if (p2p.roomCode && !p2p.myFighterCache && getP1Fighter()) {
    p2p.myFighterCache = getP1Fighter();
    if (p2p.isTransportOpen()) p2p.sendFighter(getP1Fighter(), userNames.p1);
  }
  if (document.getElementById('screen-deck')?.classList.contains('active')) {
    renderFullDeckScreen();
  } else if (document.getElementById('screen-game-prep')?.classList.contains('active')) {
    renderGamePrepScreen();
  }
  attachSpringButtons();
  updateLobbyCounts();
  syncProfileAvatarUI();
  applyRagdollLayoutToDom(loadRagdollLayout());
  syncOnlineShareLabels();
  syncSettingsModalUI();
  syncBattleQuitControlsUI();
  syncUsernameInputsUI();
  syncProfileAvatarUI();
  syncBattleStampButtonsUI();
  syncStreamerCounterUI();
  syncSafeModeUI();
  updateToyboxWaitingRoomUI();

  const params = bootParams;
  const invitedRoom = bootInvitedRoom;
  const invitedGame = params.get('game');

  if (invitedRoom.length === 4) {
    // Clean query string so reload doesn't re-join stale room
    const cleanUrl = window.location.pathname + window.location.hash;
    window.history.replaceState({}, '', cleanUrl);

    const enterInvitedOnlineRoom = () => {
      playMode = 'multi';
      document.getElementById('tab-single').classList.remove('active');
      document.getElementById('tab-multi').classList.add('active');
      document.getElementById('multi-subbar').classList.remove('hidden');
      document.getElementById('room-code-input').value = invitedRoom;

      if (invitedGame && GAME_INFO[invitedGame]) {
        selectedGame = invitedGame;
        returnScreenFromOnline = 'screen-game-prep';
        renderGamePrepScreen();
        showScreen('screen-game-prep');
      } else {
        returnScreenFromOnline = 'screen-lobby';
        updateToyboxWaitingRoomUI();
        syncSafeModeUI();
        showScreen('screen-online');
      }

      p2p.joinRoom(invitedRoom, getP1Fighter(), userNames.p1);
      trackAnalyticsEvent('online_room_action', { action: 'join_invite', lang: getLang() });
      showShareToast(`招待リンクからルーム【${invitedRoom}】へ自動合流中...！`);
    };

    requireTermsConsent(enterInvitedOnlineRoom);
  }

  // 通常起動（タイトル画面）でも確実にBGMが鳴るよう、初回ユーザー操作（タップ・クリック・キー入力）で自動解禁！
  // ※iOS Safari等ではpointerdownだけだと拒否される場合があるため、click/touchend/keydownも併用し、再生成功まで確実に監視する
  const unlockBgmOnGesture = () => {
    const res = ensureBGM();
    if (res && typeof res.then === 'function') {
      res.then((started) => {
        if (started) {
          window.removeEventListener('pointerdown', unlockBgmOnGesture);
          window.removeEventListener('click', unlockBgmOnGesture);
          window.removeEventListener('touchend', unlockBgmOnGesture);
          window.removeEventListener('keydown', unlockBgmOnGesture);
        }
      });
    }
  };
  window.addEventListener('pointerdown', unlockBgmOnGesture, { passive: true });
  window.addEventListener('click', unlockBgmOnGesture, { passive: true });
  window.addEventListener('touchend', unlockBgmOnGesture, { passive: true });
  window.addEventListener('keydown', unlockBgmOnGesture);

  // PWA Service Worker 登録（本番Web環境のみ／ネイティブCapacitorアプリではスキップ）
  if (import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }, { once: true });
  }

  // バックグラウンド移行時のBGM停止＆バトル自動ポーズ（Web・PWA・Capacitor共通）
  const applyAppActiveState = (isActive) => {
    setAppBackgroundAudioPaused(!isActive);
    appBackgroundPaused = !isActive;
    syncBattlePauseState();
  };
  document.addEventListener('visibilitychange', () => {
    applyAppActiveState(!document.hidden);
  });

  if (Capacitor.isNativePlatform()) {
    CapApp.addListener('appStateChange', ({ isActive }) => {
      applyAppActiveState(Boolean(isActive));
    }).catch(() => {});

    // Androidハードウェア「戻る」ボタン対応（モーダル閉じる → バトル中は設定ポーズ → サブ画面はロビーへ）
    CapApp.addListener('backButton', ({ canGoBack }) => {
      const openModalCloseIds = [
        ['guide-modal', 'btn-close-guide-modal'],
        ['context-help-modal', 'btn-close-ctx-help'],
        ['gp-cert-modal', 'btn-close-gp-cert'],
        ['scoop-album-modal', 'btn-close-scoop-album'],
        ['titles-modal', 'btn-close-titles-modal'],
        ['result-collage-modal', 'btn-close-result-collage'],
        ['terms-consent-modal', 'btn-close-terms-consent'],
        ['quit-match-confirm-modal', 'btn-confirm-quit-no'],
        ['ragdoll-layout-editor-modal', 'btn-close-ragdoll-layout'],
        ['share-modal', 'btn-close-share-modal'],
        ['whatis-modal', 'btn-close-whatis-modal'],
        ['customize-modal', 'btn-close-customize-modal'],
        ['settings-modal', 'btn-close-settings-modal']
      ];
      for (const [modalId, closeBtnId] of openModalCloseIds) {
        const m = document.getElementById(modalId);
        if (m && !m.classList.contains('hidden')) {
          document.getElementById(closeBtnId)?.click();
          return;
        }
      }
      if (document.body.classList.contains('in-battle-mode')) {
        openSettingsModal();
        return;
      }
      if (document.getElementById('screen-game-prep')?.classList.contains('active')) {
        document.getElementById('btn-prep-back')?.click();
        return;
      }
      if (document.getElementById('screen-deck')?.classList.contains('active')) {
        document.getElementById('btn-deck-back')?.click();
        return;
      }
      if (document.getElementById('screen-stamps')?.classList.contains('active')) {
        document.getElementById('btn-stamps-back')?.click();
        return;
      }
      if (document.getElementById('screen-player-profile')?.classList.contains('active')) {
        document.getElementById('btn-player-profile-back')?.click();
        return;
      }
      if (document.getElementById('screen-cutout')?.classList.contains('active')) {
        document.getElementById('btn-close-cutout')?.click();
        return;
      }
      if (document.getElementById('screen-online')?.classList.contains('active')) {
        document.getElementById('btn-close-online')?.click();
        return;
      }
      if (document.getElementById('screen-lobby')?.classList.contains('active')) {
        showScreen('screen-title');
        return;
      }
      if (!canGoBack) {
        CapApp.exitApp().catch(() => {});
      }
    }).catch(() => {});
  }
})();
