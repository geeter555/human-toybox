/**
 * GAME 03: ぼこすかタイマンバトル（v11.0 本格HP制・穴なし地続き・ビッグキャラ2D格闘ゲーム！）
 *
 * - HP制（体力0でラウンドKO！）：上部左右に鉄拳・スト2風の対称HPゲージ＋遅延ダメージ赤バー＋SPゲージ
 * - 穴なし・地続きステージ（標準アリーナ / ツルツル氷）：左右の画面端で壁バウンド発生！
 * - 鉄拳8比率のド迫力ビッグキャラ（画面高さ約60%）：実写キャラ＆カスタム技ポーズが巨大サイズで激突！
 * - 3すくみ読み合い＆瞬時カウンター：
 *     殴る（最速ストレート） ＞ 蹴る（大振り蹴りを瞬時に「割り込みカウンター!!」）
 *     蹴る（ヘビーキック）   ＞ ガード（防御を「ガードブレイク!!」で大ダメージ＆壁バウンド！）
 *     ガード（発生0ms防御）  ＞ 殴る（被ダメ0＋自動で「ジャストカウンター!!」反撃＆SP大量獲得！）
 * - 4タイプ別パッシブ特性 ＆ タイプ別SP必殺技（SP 100%・無敵＆ガード貫通）：
 *     POWER ：通常攻撃+22%・ガード破壊超強化 ／ SP「ギガインパクト正拳突き」（40HP一撃＆壁激突）
 *     WEIGHT：最大HP 118・ガード延長＆反撃強化 ／ SP「どすこいアースクエイク」（28HP＋4.6秒スーパーアーマー）
 *     SPEED ：発生-22ms最速＆硬直短縮 ／ SP「音速メテオラッシュ」（8連打23HP＋SP10%還元）
 *     ROLL  ：SP増加+28%＆カウンター時SP強化 ／ SP「大回転サイクロン投げ」（空中大回転叩きつけ35HP）
 */

import {
  playSE,
  playComboChime,
  playComicFoley,
  setBgmIntensity,
  announceAction,
  getAppSettings
} from './audio.js';
import { getFighterDrawable, getFighterActionDrawable, sanitizeFighterQuips } from './cutout.js';
import { ensureFighterPoseRig, drawHybridActionFighter } from './pose_rig.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
import {
  RAGDOLL_PIXI_VFX_ASSETS,
  syncRagdollPixiCamera,
  renderRagdollPixiVfx
} from './pixi_ragdoll_vfx.js';

export const RAGDOLL_SP_TYPES = {
  power: {
    key: 'power',
    statLabel: 'POWER',
    name: 'ギガインパクト正拳突き',
    short: '正拳突き',
    color: '#ff2d55',
    bandGrad: ['#ff1e42', '#ff7b00', '#ffe047'],
    passiveTitle: '剛腕フィニッシャー',
    passiveDesc: '弱・強攻撃のダメージ+22%、ガード破壊さらに超強化！',
    spDesc: 'ガード＆アーマー貫通・最大40HPを吹き飛ばす超重量ストレート＋壁激突！'
  },
  weight: {
    key: 'weight',
    statLabel: 'WEIGHT',
    name: 'どすこいアースクエイク',
    short: '地震ダイブ',
    color: '#22c55e',
    bandGrad: ['#16a34a', '#4ade80', '#ffe047'],
    passiveTitle: '不動の鉄壁ボディ',
    passiveDesc: '最大HP118（他よりタフ！）、ジャストガード延長＆反撃強化！',
    spDesc: '全体衝撃波ダイブ28HP＋4.6秒間の金剛スーパーアーマー（被ダメ35%軽減）！'
  },
  speed: {
    key: 'speed',
    statLabel: 'SPEED',
    name: '音速メテオラッシュ',
    short: '音速連打',
    color: '#00b4ff',
    bandGrad: ['#0284c7', '#38bdf8', '#e0f2fe'],
    passiveTitle: '神速インファイター',
    passiveDesc: '弱・強攻撃の発生-22ms最速＆硬直短縮で割り込み最強！',
    spDesc: '超高速8連コンボ乱打＋SP還元で怒涛の攻め継続！'
  },
  roll: {
    key: 'roll',
    statLabel: 'ROLL',
    name: '大回転サイクロン投げ',
    short: 'サイクロン投げ',
    color: '#a855f7',
    bandGrad: ['#7e22ce', '#c084fc', '#ffe047'],
    passiveTitle: '超回転ゲージマスター',
    passiveDesc: 'SPゲージ増加+28%＆カウンター時SP強化で必殺回転率No.1！',
    spDesc: '相手を掴んで空中グルグル大回転→床＆壁へ豪快叩きつけ35HP！'
  }
};

export function getRagdollSpProfile(fighter) {
  const st = fighter?.stats || { power: 60, weight: 60, speed: 60, spin: 60 };
  const entries = [
    ['power', Number(st.power) || 0],
    ['weight', Number(st.weight) || 0],
    ['speed', Number(st.speed) || 0],
    ['roll', Number(st.spin) || 0]
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return RAGDOLL_SP_TYPES[entries[0][0]] || RAGDOLL_SP_TYPES.power;
}

const WORLD_W = 1000;
const WORLD_H = 480;
const CENTER_X = WORLD_W * 0.5;
const FLOOR_Y = 442;
const FIGHTER_DRAW_SIZE = 280; // 鉄拳8比率：画面高さの約58%のド迫力ビッグキャラ！
const FIXED_DT = 1000 / 60;

function getArenaBounds() {
  return { left: 215, right: 785 };
}

export class RagdollBrawlGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks || {};
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myKey = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    this.p1Name = String(opts.p1Name || 'プレイヤー1').slice(0, 6);
    this.p2Name = String(opts.p2Name || (this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU')).slice(0, 6);
    this.p1AvatarImg = opts.p1AvatarImg || null;
    this.p2AvatarImg = opts.p2AvatarImg || null;
    this.cpuDifficulty = (opts.cpuDifficulty === 'weak' || opts.cpuDifficulty === 'strong') ? opts.cpuDifficulty : 'normal';

    this.targetWins = Math.max(1, Math.min(3, Number(opts.ragdollTargetWins) || 2));
    const st = opts.ragdollStage;
    this.stageMode = st === 'ice' ? 'ice' : 'standard';
    this.arena = getArenaBounds();

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.currentRound = 1;
    this.readyLocked = true;
    this.finished = false;
    this.roundPauseUntil = 0;
    this.hitStopUntil = 0;
    this.roundCutin = null;
    this.spCutin = null;
    this.koBanner = null;
    this.activeThrow = null;
    this.activeRush = null;
    this.finishZoom = null;

    this.camShake = new TraumaCamera({ maxPx: 22, maxRot: 0.012, decayPerSec: 2.5 });
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('ragdoll', Number(opts.matchSeed) || 0);

    this.statsCounters = {
      p1: { hits: 0, counters: 0, guardBreaks: 0, spHits: 0, maxCombo: 0 },
      p2: { hits: 0, counters: 0, guardBreaks: 0, spHits: 0, maxCombo: 0 }
    };

    this.balloons = [];
    this.emoteBubbles = [];
    this.popups = [];
    this.flashes = [];
    this.shockRings = [];
    this.particles = [];
    this.trails = [];

    this.running = false;
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();
    this.roundTimer = null;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;
    this.aiNextThinkAt = 0;
    this.aiLastReactedFoeActAt = 0;
    this.aiLastReactedAirTechAt = 0;
    this.cpuRecentFoeThrows = [];
    this.cpuRecentFoeStrongs = [];
    this._lastSpNotifyKey = '';
    this.wallImpacts = [];
    this.shards = [];
    this.comboBanner = { p1: null, p2: null };

    this.bgImg = new Image();
    this.bgImg.src = '/assets/ui/stage_ragdoll.jpg';
    this.stageBgStandardImg = new Image();
    this.stageBgStandardImg.src = '/assets/stage/ragdoll/bg_ragdoll_arena.jpg';
    this.stageBgIceImg = new Image();
    this.stageBgIceImg.src = '/assets/stage/ragdoll/bg_ragdoll_ice.jpg';
    this.roundEmblemImg = new Image();
    this.roundEmblemImg.src = '/assets/ui/hud_round_emblem_3d.png';
    this.hitFlashImg = new Image();
    this.hitFlashImg.src = '/assets/ui/vfx_impact_sheet.png';
    // 画像生成リッチ格ゲーVFX 5種（透過PNGスプライト・フォールバック／Before比較用にも保持）
    const loadVfx = (path) => {
      const im = new Image();
      im.src = path;
      return im;
    };
    this.vfxImgs = {
      punch: loadVfx('/assets/vfx/vfx_punch_hit.png'),
      kick: loadVfx('/assets/vfx/vfx_kick_break.png'),
      parry: loadVfx('/assets/vfx/vfx_parry_counter.png'),
      shield: loadVfx('/assets/vfx/vfx_guard_shield.png'),
      sp: loadVfx('/assets/vfx/vfx_sp_burst.png')
    };
    this.slowMoActive = false;
    this.koSequence = null;
    this._redShieldCanvas = null;
    this._rimCanvas = null;
    this._rimCtx = null;
    this._legacyRagdollRender = false;
    this.pixiHost = new PixiStageHost(canvas, { preloadAssets: RAGDOLL_PIXI_VFX_ASSETS });
    this.overlayCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.overlayCtx = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;

    this.p1 = this.createFighterState('p1', p1Fighter, CENTER_X - 106, 1);
    this.p2 = this.createFighterState('p2', p2Fighter, CENTER_X + 106, -1);

    // 1枚写真からのリアルタイム2D骨格リグをバックグラウンドで自動準備
    ensureFighterPoseRig(p1Fighter).catch(() => {});
    ensureFighterPoseRig(p2Fighter).catch(() => {});

    // BGMは常に一定テンポ（1.0x）で安定再生
    setBgmIntensity('normal');
    this.notifySpUI();
  }

  createFighterState(owner, fighter, x, facing) {
    const typeProfile = getRagdollSpProfile(fighter);
    const maxHp = typeProfile.key === 'weight' ? 118 : 100;
    return {
      owner,
      fighter,
      typeKey: typeProfile.key,
      typeProfile,
      x,
      y: FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45,
      vx: 0,
      vy: 0,
      angle: 0,
      angVel: 0,
      facing,
      grounded: true,
      maxHp,
      hp: maxHp,
      displayHp: maxHp,
      hpPopAt: 0,
      spGauge: 0,
      guardHp: 2,
      maxGuardHp: 2,
      guardRegenProgress: 0,
      guardReleasedAt: 0,
      guardCrackedAt: 0,
      guardResetAt: 0,
      guardHeldInput: false,
      airKickReadyUntil: 0,
      upperJuggledUntil: 0,
      airComboInvulnUntil: 0,
      airTechWindowUntil: 0,
      airTechArmedAt: 0,
      guardBreakStunUntil: 0,
      upperWhiffVulnerable: false,
      upperLandingPunishUntil: 0,
      spBlockedPunishUntil: 0,
      chargingMove: null,
      bufferedInput: null,
      armorUntil: 0,
      hurtUntil: 0,
      stunUntil: 0,
      comboCount: 0,
      lastHitAt: 0,
      punchComboStep: 0,
      punchComboUntil: 0,
      action: null,
      cooldownUntil: 0
    };
  }

  isSpInvulnerable(f, now = performance.now()) {
    if (!f || f.hp <= 0) return false;
    if (this.activeRush?.attacker === f) return true;
    if (this.activeThrow?.attacker === f && !this.activeThrow.isNormalThrow) return true;
    if (f.action && f.action.kind === 'sp') {
      if (f.action.spBlocked) return false;
      const ph = this.getActionPhase(f, now);
      return ph.phase === 'startup' || ph.phase === 'active';
    }
    return false;
  }

  getCounterHintAction(now = performance.now()) {
    if (this.readyLocked || this.finished || this.finishZoom || this.activeThrow || this.activeRush) return null;
    if (now < (this.roundPauseUntil || 0)) return null;
    const my = this.myKey === 'p1' ? this.p1 : this.p2;
    const foe = this.myKey === 'p1' ? this.p2 : this.p1;
    if (!my || !foe || my.hp <= 0 || foe.hp <= 0) return null;

    // 案A：相手のSP暗転中は「暗転返し（SP100%）」または「ガードで防ぐ」ボタンを金色に光らせて直感ガイド！
    if (this.spCutin) {
      if (this.spCutin.actorKey !== this.myKey && !this.spCutin.counterSp) {
        return (my.spGauge || 0) >= 100 ? 'sp' : 'guard';
      }
      return null;
    }

    // 跳びアッパー命中直後の空中コンボチャンスは強キックボタンを金色に光らせて直感ガイド！
    if (!my.grounded && now <= (my.airKickReadyUntil || 0) && (!my.action || my.action.kind === 'upper')) {
      return 'kick';
    }

    const dist = Math.abs(foe.x - my.x);
    if (dist > 375) return null;
    // 相手のSPをガードした直後の大スキ（確定反撃チャンス！）
    if (now <= (foe.spBlockedPunishUntil || 0)) return 'punch';
    if (foe.chargingMove) return 'punch';
    const foeAct = foe.action;
    if (!foeAct) return null;
    const foePh = this.getActionPhase(foe, now);
    if ((foeAct.kind === 'kick' || foeAct.kind === 'throw') && foePh.phase === 'startup') return 'punch';
    if ((foeAct.kind === 'punch' || foeAct.kind === 'upper') && foePh.phase === 'startup') return 'guard';
    if (foeAct.kind === 'guard' && foePh.phase === 'active') return 'kick';
    return null;
  }

  notifySpUI(now = performance.now()) {
    const my = this.myKey === 'p1' ? this.p1 : this.p2;
    const p1Sp = Math.round(this.p1?.spGauge || 0);
    const p2Sp = Math.round(this.p2?.spGauge || 0);
    // 案A：相手SP暗転中でも自分SP100%なら「暗転返し」用にボタン活性化！
    const canCounterSp = Boolean(
      this.spCutin &&
      this.spCutin.actorKey !== this.myKey &&
      !this.spCutin.counterSp &&
      my &&
      my.hp > 0 &&
      now >= (my.stunUntil || 0)
    );
    const ready = Boolean(
      !this.readyLocked &&
      !this.finished &&
      (!this.spCutin || canCounterSp) &&
      !this.activeThrow &&
      !this.activeRush &&
      now >= (this.roundPauseUntil || 0) &&
      (my?.spGauge || 0) >= 100
    );
    const hintAction = this.getCounterHintAction(now);
    const comboStep = (my && now <= (my.punchComboUntil || 0)) ? (my.punchComboStep || 0) : 0;
    const guardHolding = Boolean(my?.action?.kind === 'guard' && this.getActionPhase(my, now).phase === 'active');
    const maxGuardHp = my?.maxGuardHp || 2;
    const curGuardHp = my?.guardHp ?? maxGuardHp;
    const guardCracked = curGuardHp < maxGuardHp;
    const guardRegenPct = (guardCracked && my)
      ? Math.max(0, Math.min(100, Math.round((my.guardRegenProgress || 0) * 50) * 2))
      : 0;
    const key = `${p1Sp}_${p2Sp}_${ready ? 1 : 0}_${my?.typeKey || ''}_${hintAction || ''}_${comboStep}_${guardHolding ? 1 : 0}_${guardCracked ? 1 : 0}_${guardRegenPct}`;
    if (key === this._lastSpNotifyKey) return;
    this._lastSpNotifyKey = key;
    this.callbacks.onRagdollSpState?.({
      p1Sp,
      p2Sp,
      mySp: Math.round(my?.spGauge || 0),
      ready,
      hintAction,
      punchComboStep: comboStep,
      guardHolding,
      guardCracked,
      guardRegenPct,
      spProfile: my?.typeProfile || RAGDOLL_SP_TYPES.power
    });
  }

  isInRage(f) {
    return Boolean(f && f.hp > 0 && (f.hp / Math.max(1, f.maxHp)) <= 0.25);
  }

  addSpGauge(f, amount) {
    if (!f || amount <= 0) return;
    const rollPassive = f.typeKey === 'roll' ? 1.28 : 1.0;
    const rollStat = 1 + ((f.fighter?.stats?.spin || 60) - 60) * 0.003;
    const rageMult = this.isInRage(f) ? 1.35 : 1.0;
    const prev = f.spGauge || 0;
    f.spGauge = Math.min(100, prev + amount * rollPassive * rollStat * rageMult);
    if (prev < 100 && f.spGauge >= 100) {
      playSE('confirm_big', 0.9);
      const col = f.typeProfile?.color || '#ffe047';
      this.shockRings.push({ x: f.x, y: f.y - 16, maxR: 165, color: col, born: performance.now(), dur: 380 });
      this.shockRings.push({ x: f.x, y: f.y - 16, maxR: 115, color: '#ffe047', born: performance.now(), dur: 280 });
      this.spawnBurst(f.x, f.y - 20, '#ffe047', 16);
    }
    this.notifySpUI();
  }

  getActionTimings(actor, kind, comboStep = 0) {
    const spd = actor.fighter?.stats?.speed || 60;
    const spdFast = ((spd - 60) / 40) * 20;
    const isSpeedType = actor.typeKey === 'speed';
    const isWeightType = actor.typeKey === 'weight';
    const typeStartupBonus = isSpeedType ? 22 : 0;
    const typeRecoveryBonus = isSpeedType ? 25 : 0;
    if (kind === 'punch') {
      // 弱単押し：3連自動パンチ（強攻撃を確実に潰せるキレのある発生165ms＆軽快テンポ！）
      const stepStartup = comboStep === 1 ? 145 : (comboStep === 2 ? 170 : 165);
      const stepRec = comboStep < 2 ? Math.max(70, 95 - typeRecoveryBonus) : Math.max(130, 175 - typeRecoveryBonus);
      return {
        startupMs: Math.round(Math.max(115, Math.min(205, stepStartup - spdFast - typeStartupBonus))),
        activeMs: comboStep === 2 ? 185 : 145,
        recoveryMs: stepRec
      };
    }
    if (kind === 'upper') {
      // 弱長押し離し：跳びアッパー（昇龍のように高く跳び上がり、投げ回避＋空中キック追撃可！）
      return {
        startupMs: Math.round(Math.max(135, Math.min(215, 175 - spdFast - typeStartupBonus))),
        activeMs: 225,
        recoveryMs: Math.max(215, 265 - typeRecoveryBonus)
      };
    }
    if (kind === 'kick') {
      // 跳びアッパー命中後の空中追撃キックは超高速発生（165ms）で余裕をもってコンボが繋がる！
      if (!actor.grounded) {
        return {
          startupMs: Math.round(Math.max(125, Math.min(195, 165 - spdFast * 0.5 - (isSpeedType ? 15 : 0)))),
          activeMs: 220,
          recoveryMs: Math.max(140, 175 - typeRecoveryBonus)
        };
      }
      // 強単押し：大振りキック（案B：ひし形フラッシュを見てからスマホでも弱パンチで気持ちよく潰せる520ms！）
      return {
        startupMs: Math.round(Math.max(445, Math.min(570, 520 - spdFast - typeStartupBonus))),
        activeMs: 205,
        recoveryMs: Math.max(165, 215 - typeRecoveryBonus)
      };
    }
    if (kind === 'throw') {
      // 強長押し離し：投げ（ガード完全一撃貫通・掴み叩きつけ！強キック520msと揃えた500ms予備動作で見切り可能！）
      return {
        startupMs: Math.round(Math.max(425, Math.min(550, 500 - spdFast - typeStartupBonus))),
        activeMs: 200,
        recoveryMs: Math.max(165, 220 - typeRecoveryBonus)
      };
    }
    if (kind === 'guard') {
      // v13.6 全タイプ共通のガード動作・挙動（発生0ms・持続580ms・ジャスト窓220ms・硬直155ms）
      // ※反撃威力(WEIGHT)・SP回収(ROLL)などのタイプ個性は反撃解決側で維持！
      return {
        startupMs: 0,
        activeMs: 580,
        minActiveMs: 190,
        justWindowMs: 220,
        recoveryMs: 155
      };
    }
    // sp: タイプ別必殺技！
    return {
      startupMs: 150,
      activeMs: 280,
      recoveryMs: 240
    };
  }

  canStartAction(actor, now, kind) {
    if (!actor || this.paused || this.readyLocked || this.finished || this.spCutin || this.finishZoom || this.koSequence || this.activeThrow || this.activeRush) return false;
    if (now < this.roundPauseUntil) return false;
    if (actor.hp <= 0) return false;
    if (now < actor.stunUntil) return false;
    if (kind === 'sp') {
      // v13.6 跳びアッパー空振り降下中（無防備ペナルティ中）はSPでの無敵脱出を不可に！
      if (actor.upperWhiffVulnerable || (!actor.grounded && actor.action?.kind === 'upper' && !actor.action.upperHitConfirm)) {
        return false;
      }
      // 相手のSPが暗転終了後すでに発動中（発生〜判定前）の時は割り込み受付終了済みのため、
      // 無駄にSPゲージを100%消費して不発になるバグを防止（ゲージを温存！）
      const foe = actor === this.p1 ? this.p2 : this.p1;
      if (foe?.action?.kind === 'sp' && !foe.action.hitResolved && !foe.action.spBlocked) {
        return false;
      }
      return (actor.spGauge || 0) >= 100 && (!actor.action || actor.action.kind === 'guard');
    }
    // 跳びアッパー命中直後のエリアル追撃：空中で「キック」による空中コンボのみ解禁！
    const canAirKick = kind === 'kick' && !actor.grounded && (
      now <= (actor.airKickReadyUntil || 0) ||
      (actor.action && actor.action.kind === 'upper' && actor.action.upperHitConfirm)
    );
    if (canAirKick) {
      if (!actor.action) return true;
      const ph = this.getActionPhase(actor, now);
      if (actor.action.kind === 'upper' && (ph.phase === 'recovery' || (ph.phase === 'active' && ph.progress >= 0.25))) {
        return true;
      }
    }
    // 跳びアッパーを外した／ガードされた場合は着地するまで空中で無防備（ガードも次技も不可！）
    if (!actor.grounded) {
      return false;
    }
    // v12.27/v13.2 地上ガード即時切替＆連打対応：
    // 地上にいるときは通常攻撃・タメ・硬直・前回ガード解除直後からでも0msで即ガードONに切替可能！
    // ※長押し継続中（held=true）の重複発火・自身SP発生/判定中・被弾スタン中のみ除外
    if (kind === 'guard') {
      if (actor.action && actor.action.kind === 'guard' && actor.action.held) return false;
      if (actor.action && actor.action.kind === 'sp') {
        const spPh = this.getActionPhase(actor, now);
        if (spPh.phase === 'startup' || spPh.phase === 'active') return false;
      }
      return true;
    }
    // 瞬時カウンター操作性：ガード中に相手が強攻撃を構えた時は20ms経過後から即座に弱攻撃等で割り込み切替可能！
    if (actor.action && actor.action.kind === 'guard') {
      const ph = this.getActionPhase(actor, now);
      if (ph.phase === 'active' && kind !== 'guard' && (now - actor.action.startAt) >= 20) {
        return true;
      }
      return false;
    }
    // 「殴る」3連コンボ：1・2段目が命中した直後はリカバリーをキャンセルしてテンポよく次段へ繋げる！
    if (kind === 'punch' && actor.action && actor.action.kind === 'punch' && actor.action.hitResolved && (actor.action.comboStep || 0) < 2) {
      const ph = this.getActionPhase(actor, now);
      if (ph.phase === 'recovery' || (ph.phase === 'active' && ph.progress >= 0.65)) {
        return true;
      }
    }
    if (actor.action) return false;
    if (now < actor.cooldownUntil) return false;
    return true;
  }

  triggerAction(targetKey, kind, now = performance.now(), opts = {}) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    const foe = targetKey === 'p1' ? this.p2 : this.p1;
    if (!actor) return false;

    const isCpuP2 = !this.isOnline && !this.isLocal2P && targetKey === 'p2';
    if (kind === 'guard' && opts.hold && !opts.fromBuffer && !isCpuP2) {
      actor.guardHeldInput = true;
    }

    // v12.27 ラウンド開始前（READY/GOロック中・次ラウンド移行演出中）のガード先行受付！
    // 開幕いきなり殴られたりSP発動されても、解禁1フレーム目で確実にガードが張れる！
    if (kind === 'guard' && !opts.fromBuffer && !this.paused && !this.finished && !this.koSequence && actor.hp > 0 && (this.readyLocked || now < this.roundPauseUntil)) {
      actor.bufferedInput = {
        kind: 'guard',
        opts: { hold: Boolean(opts.hold), fromBuffer: true },
        expiresAt: opts.hold ? Infinity : (Math.max(now, this.roundPauseUntil || now) + 950)
      };
      return true;
    }

    // 案A：相手のSP暗転中（Super Freeze）の特別応答：① 暗転返しSP CLASH!! ② 先行ガード入力！
    if (this.spCutin && !this.paused && !this.readyLocked && !this.finished && !this.koSequence && !this.finishZoom && actor.hp > 0) {
      const ci = this.spCutin;
      if (ci.actorKey !== targetKey && !ci.counterSp) {
        if (kind === 'sp' && (actor.spGauge || 0) >= 100 && now >= (actor.stunUntil || 0)) {
          actor.spGauge = 0;
          actor.action = null;
          actor.chargingMove = null;
          actor.bufferedInput = null;
          actor.punchComboStep = 0;
          actor.punchComboUntil = 0;
          ci.counterSp = {
            actor,
            actorKey: targetKey,
            triggeredAt: now,
            isCritical: this.isInRage(actor)
          };
          // 暗転返しスプリットカットインを見せるため演出時間を延長
          ci.dur = Math.max(ci.dur, (now - ci.startAt) + 430);
          playComicFoley('sp_cutin', 1.0);
          playSE('confirm_big', 1.0);
          this.commandLog.record('SP_COUNTER', targetKey, {});
          this.notifySpUI(now);
          return true;
        }
        if (kind === 'guard' && !opts.fromBuffer && actor.grounded) {
          // 暗転を見てからガードを押せば暗転明け1フレーム目で確実にガード成立（スト6式先行ガード！）
          actor.bufferedInput = {
            kind: 'guard',
            opts: { hold: Boolean(opts.hold), fromBuffer: true },
            expiresAt: ci.startAt + ci.dur + 260
          };
          return true;
        }
      }
      return false;
    }

    // v13.4/v13.8 受身ガード（TECH!）：相手の攻撃（アッパー・空中強・キック・投げ・SP等）で空中に浮いたときは
    // ガードブレイク2.5秒ピヨリスタン中を除きいつでも受身可能！のけぞりを即解除＆最速着地即ガード！
    if (
      kind === 'guard' &&
      !opts.fromBuffer &&
      !this.paused && !this.readyLocked && !this.finished && !this.koSequence && !this.spCutin &&
      actor.hp > 0 &&
      now >= (actor.guardBreakStunUntil || 0) &&
      now <= (actor.airTechWindowUntil || 0)
    ) {
      actor.airTechWindowUntil = 0;
      actor.airTechArmedAt = 0;
      actor.upperJuggledUntil = 0;
      actor.stunUntil = 0;
      actor.hurtUntil = 0;
      actor.angle = 0;
      actor.angVel = 0;
      actor.vx *= 0.42;
      if (!actor.grounded) {
        actor.vy = Math.max(actor.vy, 7.6);
      }
      actor.airComboInvulnUntil = Math.max(actor.airComboInvulnUntil || 0, now + 420);
      this.shockRings.push({ x: actor.x, y: actor.y - 16, maxR: 138, color: '#38bdf8', born: now, dur: 280 });
      this.spawnBurst(actor.x, actor.y - 14, '#7dd3fc', 16);
      this.addPopup('TECH!', actor.x, actor.y - 54, '#38bdf8');
      playSE('confirm_big', 0.86);
      this.commandLog.record('AIR_TECH', targetKey, {});
      if (actor.grounded && this.canStartAction(actor, now, 'guard')) {
        return this.triggerAction(targetKey, 'guard', now, { hold: Boolean(opts.hold), fromBuffer: true });
      }
      actor.bufferedInput = {
        kind: 'guard',
        opts: { hold: Boolean(opts.hold), fromBuffer: true },
        expiresAt: now + 680
      };
      return true;
    }

    if (!this.canStartAction(actor, now, kind)) {
      // 格ゲー標準の先行入力バッファ（230ms）：硬直終了直前のタップも余裕をもって最速発動！
      // ※ただし相手SP発動中（暗転終了後の割り込み手遅れタイミング）にSPを押した場合は無駄消費防止のためバッファしない
      const foeSpInFlight = Boolean(foe?.action?.kind === 'sp' && !foe.action.hitResolved && !foe.action.spBlocked);
      if (!opts.fromBuffer && !this.paused && !this.readyLocked && !this.finished && !this.koSequence && actor.hp > 0 && now >= this.roundPauseUntil) {
        if (kind !== 'sp' || ((actor.spGauge || 0) >= 100 && !foeSpInFlight)) {
          actor.bufferedInput = { kind, opts: { ...opts, fromBuffer: true }, expiresAt: now + 230 };
        }
      }
      return false;
    }
    actor.bufferedInput = null;
    if (actor.chargingMove) actor.chargingMove = null;
    if (kind !== 'guard' && actor.airComboInvulnUntil > now) {
      actor.airComboInvulnUntil = 0;
    }
    if (kind === 'guard') {
      actor.cooldownUntil = 0;
      actor.punchComboStep = 0;
      actor.punchComboUntil = 0;
    }
    if (actor.action && actor.action.kind === 'guard' && kind !== 'guard') {
      actor.guardReleasedAt = now;
    }

    if (Math.abs(foe.x - actor.x) > 4) {
      actor.facing = foe.x >= actor.x ? 1 : -1;
    }

    if (kind === 'sp') {
      const isCritical = this.isInRage(actor);
      actor.spGauge = 0;
      actor.action = null;
      actor.punchComboStep = 0;
      actor.punchComboUntil = 0;
      this.spCutin = {
        actor,
        actorKey: targetKey,
        startAt: now,
        dur: 580,
        isCritical,
        counterSp: null,
        cpuReacted: false
      };
      this.notifySpUI(now);
      playComicFoley('sp_cutin', 0.96);
      this.commandLog.record('SP', targetKey, { isCritical });
      return true;
    }

    let comboStep = 0;
    if (kind === 'punch') {
      if (now <= (actor.punchComboUntil || 0) && (actor.punchComboStep || 0) > 0) {
        comboStep = Math.min(2, actor.punchComboStep);
      } else {
        comboStep = 0;
      }
    } else {
      actor.punchComboStep = 0;
      actor.punchComboUntil = 0;
    }

    const timings = this.getActionTimings(actor, kind, comboStep);
    const isAirKickAction = kind === 'kick' && !actor.grounded;
    // 空中キック追撃発動時は双方を一瞬フワッと浮かせつつ相手へ飛び込み、確実に空中で叩き込める！
    if (isAirKickAction) {
      const dirToFoe = foe.x >= actor.x ? 1 : -1;
      actor.vx = dirToFoe * 4.5;
      actor.vy = Math.min(actor.vy, -3.6);
      actor.airKickReadyUntil = 0;
      if (foe && !foe.grounded && now <= (foe.upperJuggledUntil || 0)) {
        foe.vy = Math.min(foe.vy, -2.6);
      }
    }
    const isHoldGuard = kind === 'guard' && Boolean(opts.hold) && !isCpuP2;
    actor.action = {
      kind,
      comboStep,
      isAirKick: isAirKickAction,
      startAt: now,
      ...timings,
      // ガードは長押し中ずっと完全持続（時間切れなし！）
      activeMs: isHoldGuard ? Infinity : timings.activeMs,
      held: isHoldGuard,
      slowMoBudgetMs: 420,
      hitResolved: false,
      counterTriggered: false,
      jumpLaunched: false,
      upperHitConfirm: false
    };

    if (targetKey === 'p1' && (kind === 'kick' || kind === 'throw')) {
      this.cpuRecentFoeStrongs.push({ kind, at: now });
      if (this.cpuRecentFoeStrongs.length > 10) this.cpuRecentFoeStrongs.shift();
      if (kind === 'throw') {
        this.cpuRecentFoeThrows.push(now);
        if (this.cpuRecentFoeThrows.length > 8) this.cpuRecentFoeThrows.shift();
      }
    }

    if (kind === 'punch') playSE('cursor', comboStep === 2 ? 0.92 : 0.72);
    else if (kind === 'upper') playSE('confirm_big', 0.78);
    else if (kind === 'kick') playSE('pop', 0.85);
    else if (kind === 'throw') playSE('bumper', 0.78);
    else if (kind === 'guard') playSE('glue', 0.65);

    this.commandLog.record(kind.toUpperCase(), targetKey, { comboStep, hold: isHoldGuard });
    return true;
  }

  canChargeMove(actor, now = performance.now()) {
    if (!actor || this.paused || this.readyLocked || this.finished || this.spCutin || this.finishZoom || this.koSequence) return false;
    if (now < this.roundPauseUntil || actor.hp <= 0) return false;
    if (this.activeThrow || this.activeRush) return false;
    if (!actor.grounded) return false;
    if (now < (actor.stunUntil || 0) || now < (actor.guardBreakStunUntil || 0) || now < (actor.cooldownUntil || 0)) return false;
    // ガード中だけは長押しタメへ移行可。それ以外の行動（投げ・跳びアッパー・キック・パンチ等）が終わるまでは絶対に溜め不可！
    if (actor.action && actor.action.kind !== 'guard') return false;
    return true;
  }

  canChargeAction(now = performance.now()) {
    const actor = this.myKey === 'p1' ? this.p1 : this.p2;
    return this.canChargeMove(actor, now);
  }

  startCharge(targetKey, kind, now = performance.now()) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    if (!this.canChargeMove(actor, now)) return false;
    if (kind !== 'upper' && kind !== 'throw') return false;
    // ガード中にタメ始めたらガードを解除して無防備タメ姿勢へ移行
    if (actor.action && actor.action.kind === 'guard') {
      actor.action = null;
      actor.guardReleasedAt = now;
    }
    actor.chargingMove = { kind, startAt: now };
    playSE('cursor', 0.55);
    this.notifySpUI(now);
    return true;
  }

  releaseCharge(targetKey, kind, now = performance.now()) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    if (!actor) return false;
    // 実際に溜めが成立していた場合のみ発動（行動中の早期リリースで即投げループになるのを防止）
    if (!actor.chargingMove) return false;
    const chKind = kind || actor.chargingMove.kind;
    actor.chargingMove = null;
    this.notifySpUI(now);
    if (!chKind) return false;
    return this.triggerAction(targetKey, chKind, now);
  }

  cancelCharge(targetKey, now = performance.now()) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    if (!actor) return;
    if (actor.chargingMove) {
      actor.chargingMove = null;
      this.notifySpUI(now);
    }
  }

  releaseGuard(targetKey, now = performance.now()) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    if (!actor) return;
    actor.guardHeldInput = false;
    if (actor.bufferedInput?.kind === 'guard' && actor.bufferedInput.opts?.hold) {
      if (this.readyLocked || now < this.roundPauseUntil) {
        // ラウンド開始前にボタンを離した場合は、長押し維持を解除して直前タップ分の短い先行のみ残す
        actor.bufferedInput.opts.hold = false;
        actor.bufferedInput.expiresAt = now + 260;
      } else {
        actor.bufferedInput.opts.hold = false;
      }
    }
    if (!actor.action || actor.action.kind !== 'guard') return;
    // v13.2 ガード即時解除：ボタンを離した瞬間に作動⇔解除が0msで切り替わり、
    // 長押し⇒離し⇒単押し連打でも一切引っかからず即座に再ガードできる！
    actor.action = null;
    actor.cooldownUntil = 0;
    actor.guardReleasedAt = now;
  }

  sendAndAct(kind, opts = {}) {
    const ok = this.triggerAction(this.myKey, kind, performance.now(), opts);
    if (ok && this.isOnline) {
      this.net.send({ kind: 'rag_act', actor: this.myKey, act: kind, hold: Boolean(opts.hold) });
    }
  }

  actionPunch() { this.sendAndAct('punch'); }
  actionUpper() { this.sendAndAct('upper'); }
  actionKick() { this.sendAndAct('kick'); }
  actionThrow() { this.sendAndAct('throw'); }
  actionChargeStart(kind) {
    const ok = this.startCharge(this.myKey, kind, performance.now());
    if (ok && this.isOnline) {
      this.net.send({ kind: 'rag_act', actor: this.myKey, act: 'charge_start', chargeKind: kind });
    }
  }
  actionChargeRelease(kind) {
    const actor = this.myKey === 'p1' ? this.p1 : this.p2;
    const resolvedKind = kind || actor?.chargingMove?.kind;
    const ok = this.releaseCharge(this.myKey, resolvedKind, performance.now());
    if (ok && this.isOnline && resolvedKind) {
      this.net.send({ kind: 'rag_act', actor: this.myKey, act: resolvedKind });
    }
  }
  actionChargeCancel() {
    this.cancelCharge(this.myKey, performance.now());
    if (this.isOnline) {
      this.net.send({ kind: 'rag_act', actor: this.myKey, act: 'charge_cancel' });
    }
  }
  actionGuard() { this.sendAndAct('guard'); }
  actionGuardHold(isDown) {
    if (isDown) {
      this.sendAndAct('guard', { hold: true });
    } else {
      this.releaseGuard(this.myKey);
      if (this.isOnline) {
        this.net.send({ kind: 'rag_act', actor: this.myKey, act: 'guard_release' });
      }
    }
  }
  actionSp() { this.sendAndAct('sp'); }

  // 旧APIとの安全互換
  harisenSlap() { this.actionPunch(); }
  dropKick() { this.actionKick(); }
  guardPose() { this.actionGuard(); }
  setMoveInput() {}
  moveLeft() {}
  moveRight() {}
  jump() { this.actionGuard(); }
  local2PAction(kind) {
    if (!this.isLocal2P) return;
    this.triggerAction('p2', kind);
  }
  local2PMove(move) {
    if (!this.isLocal2P) return;
    if (move === 'harisen' || move === 'punch') this.triggerAction('p2', 'punch');
    else if (move === 'kick') this.triggerAction('p2', 'kick');
    else if (move === 'guard' || move === 'up') this.triggerAction('p2', 'guard');
    else if (move === 'sp') this.triggerAction('p2', 'sp');
  }

  onNetworkAction(data) {
    if (!data || typeof data !== 'object') return;
    const validActor = data.actor === 'p1' || data.actor === 'p2' ? data.actor : null;
    if (data.kind === 'rag_act' && validActor && typeof data.act === 'string') {
      if (data.act === 'guard_release') {
        this.releaseGuard(validActor);
      } else if (data.act === 'charge_start') {
        if (data.chargeKind === 'upper' || data.chargeKind === 'throw') {
          this.startCharge(validActor, data.chargeKind);
        }
      } else if (data.act === 'charge_cancel') {
        this.cancelCharge(validActor);
      } else if (['punch', 'kick', 'guard', 'upper', 'throw', 'sp'].includes(data.act)) {
        this.triggerAction(validActor, data.act, performance.now(), { hold: Boolean(data.hold) });
      }
    }
    if (data.kind === 'emote' && validActor) {
      this.triggerEmote(validActor, String(data.icon || '').slice(0, 8), data.text, true);
    }
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    if (this.finished) return;
    const cleanText = String(text || 'ナイス!').slice(0, 16);
    const now = performance.now();
    this.emoteBubbles = this.emoteBubbles.filter((b) => b.actor !== actorLabel);
    this.emoteBubbles.push({ actor: actorLabel, text: cleanText, born: now, dur: 1950 });
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: actorLabel, icon, text: cleanText });
    }
  }

  spawnBurst(x, y, color, count = 14) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3.2 + Math.random() * 8.4;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.5,
        r: 4.5 + Math.random() * 5,
        color,
        born: now,
        dur: 380 + Math.random() * 200
      });
    }
  }

  spawnShatterShards(x, y, color = '#38bdf8', count = 12) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const sp = 5.0 + Math.random() * 7.5;
      this.shards.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 2.4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.35,
        sz: 12 + Math.random() * 14,
        color,
        born: now,
        dur: 460 + Math.random() * 160
      });
    }
  }

  addPopup(text, x, y, color = '#ffe047') {
    // 画面の文字ごちゃつきを防ぐため、重要決まり手のみ同時1個・HUD下の安全位置に表示！
    this.popups = [{
      text,
      x: Math.max(150, Math.min(WORLD_W - 150, x)),
      y: Math.max(170, Math.min(WORLD_H - 90, y)),
      color,
      born: performance.now(),
      dur: 680
    }];
  }

  getActionPhase(f, now) {
    const a = f?.action;
    if (!a) return { phase: 'none', progress: 0 };
    const el = now - a.startAt;
    if (el < a.startupMs) {
      return { phase: 'startup', progress: a.startupMs > 0 ? Math.max(0, el / a.startupMs) : 1 };
    }
    if (a.held && a.kind === 'guard') {
      return { phase: 'active', progress: 0.5 };
    }
    if (el < a.startupMs + a.activeMs) {
      return { phase: 'active', progress: Math.max(0, (el - a.startupMs) / Math.max(1, a.activeMs)) };
    }
    if (el < a.startupMs + a.activeMs + a.recoveryMs) {
      return { phase: 'recovery', progress: Math.max(0, (el - a.startupMs - a.activeMs) / Math.max(1, a.recoveryMs)) };
    }
    return { phase: 'done', progress: 1 };
  }

  resolveCombatStep(now) {
    for (const f of [this.p1, this.p2]) {
      if (f.action) {
        const ph = this.getActionPhase(f, now);
        // 跳びアッパー：発生完了（active入り）の瞬間に攻撃者自身も大きく高く上空へ跳び上がる！
        if (f.action.kind === 'upper' && ph.phase === 'active' && !f.action.jumpLaunched) {
          f.action.jumpLaunched = true;
          f.upperWhiffVulnerable = true;
          f.vy = -13.8;
          f.vx = f.facing * 2.2;
          f.grounded = false;
          this.shockRings.push({ x: f.x, y: FLOOR_Y - 10, maxR: 108, color: '#ffe047', born: now, dur: 260 });
        }
        if (ph.phase === 'done') {
          const endedKind = f.action.kind;
          f.action = null;
          f.cooldownUntil = now + 65;
          if (endedKind === 'guard') f.guardReleasedAt = now;
        }
      }
      // 先行入力バッファの自動消費（硬直が解けた瞬間に最速発動＆オンライン同期！）
      if (f.bufferedInput) {
        if (now > f.bufferedInput.expiresAt) {
          f.bufferedInput = null;
        } else if (this.canStartAction(f, now, f.bufferedInput.kind)) {
          const bi = f.bufferedInput;
          f.bufferedInput = null;
          const fired = this.triggerAction(f.owner, bi.kind, now, bi.opts);
          if (fired && this.isOnline && f.owner === this.myKey) {
            this.net.send({ kind: 'rag_act', actor: this.myKey, act: bi.kind, hold: Boolean(bi.opts?.hold) });
          }
        }
      }
    }

    const a1 = this.p1.action;
    const a2 = this.p2.action;
    const p1Ph = this.getActionPhase(this.p1, now);
    const p2Ph = this.getActionPhase(this.p2, now);
    const dist = Math.abs(this.p2.x - this.p1.x);

    const isAtkKind = (k) => k === 'punch' || k === 'upper' || k === 'kick' || k === 'throw' || k === 'sp';
    const getAtkCategory = (k) => (
      k === 'sp' ? 'sp' :
      (k === 'punch' || k === 'upper') ? 'weak' :
      (k === 'kick' || k === 'throw') ? 'strong' : ''
    );
    const p1AtkReady = a1 && !a1.hitResolved && p1Ph.phase === 'active' && isAtkKind(a1.kind);
    const p2AtkReady = a2 && !a2.hitResolved && p2Ph.phase === 'active' && isAtkKind(a2.kind);
    // 同一カテゴリ相殺用「同時ぶつかり窓」：相手が同カテゴリ技の判定中または発生後半（残り110ms以内／進行45%以上）なら確実に相殺！
    const isNearClashStartup = (act, ph) => {
      if (!act || act.hitResolved || !isAtkKind(act.kind)) return false;
      if (ph.phase === 'active') return true;
      if (ph.phase === 'startup') {
        const remMs = Math.max(0, (act.startupMs || 0) - (now - act.startAt));
        return remMs <= 110 || ph.progress >= 0.45;
      }
      return false;
    };

    // 1) 同一カテゴリ技同士のぶつかり → 相殺クラッシュ!!（双方ダメージ0！）
    //    ・弱同士（パンチ/アッパー vs パンチ/アッパー）
    //    ・強同士（キック/投げ vs キック/投げ）※発生差・1P優先バグを完全解消！
    //    ・SP同士（SP vs SP → SP CLASH!!）
    const sameCatClash = Boolean(
      a1 && a2 &&
      !a1.hitResolved && !a2.hitResolved &&
      getAtkCategory(a1.kind) !== '' &&
      getAtkCategory(a1.kind) === getAtkCategory(a2.kind) &&
      (
        (p1AtkReady && isNearClashStartup(a2, p2Ph)) ||
        (p2AtkReady && isNearClashStartup(a1, p1Ph))
      ) &&
      dist <= 340
    );
    if (sameCatClash) {
      if (a1.kind === 'sp' && a2.kind === 'sp') {
        this.executeSpClash(this.p1, this.p2, now);
        return;
      }
      a1.hitResolved = true;
      a2.hitResolved = true;
      const mx = (this.p1.x + this.p2.x) * 0.5;
      const my = (this.p1.y + this.p2.y) * 0.5 - 24;
      const pushDir = this.p2.x >= this.p1.x ? 1 : -1;
      this.p1.vx = -pushDir * 12.5;
      this.p2.vx = pushDir * 12.5;
      this.addSpGauge(this.p1, 7);
      this.addSpGauge(this.p2, 7);
      this.hitStopUntil = now + 145;
      this.camShake?.add(0.75, 0, -1, 12);
      playSE('hit_heavy', 0.96);
      this.flashes.push({ x: mx, y: my, born: now, size: 250, style: 'clash' });
      this.shockRings.push({ x: mx, y: my, maxR: 165, color: '#ffe047', born: now, dur: 340 });
      this.spawnBurst(mx, my, '#ffe047', 24);
      this.addPopup('CLASH!!', mx, my - 36, '#ffe047');
      battleShaderFX.triggerShockwave({ normX: mx / WORLD_W, normY: my / WORLD_H, strength: 0.95, chroma: 1.0, rainbow: 0.8, durationMs: 380 });
      return;
    }

    // 2) すくみ＆SP優先解決（SP ＞ パンチ/アッパー ＞ キック/投げ）
    const order = [];
    if (p1AtkReady) order.push([this.p1, this.p2, a1, p2Ph]);
    if (p2AtkReady) order.push([this.p2, this.p1, a2, p1Ph]);
    order.sort((x, y) => {
      const rank = (k) => (k === 'sp' ? 4 : (k === 'punch' ? 3 : (k === 'upper' ? 2 : 1)));
      return rank(y[2].kind) - rank(x[2].kind);
    });

    for (const [atk, def, atkAct, defPh] of order) {
      if (atkAct.hitResolved || this.finished || def.hp <= 0) continue;

      // 案A：スト6式SP完全無敵（発生〜判定終了まで通常技・投げで絶対に潰されない！）
      if (atkAct.kind !== 'sp' && this.isSpInvulnerable(def, now)) {
        atkAct.hitResolved = true;
        this.shockRings.push({ x: def.x, y: def.y - 16, maxR: 118, color: '#ffe047', born: now, dur: 220 });
        continue;
      }

      // v13.4 回避案①：空中コンボ〆（アッパー⇒空中強）後の自動ハメ防止無敵／受身無敵！
      if (now < (def.airComboInvulnUntil || 0)) {
        atkAct.hitResolved = true;
        this.shockRings.push({ x: def.x, y: def.y - 16, maxR: 102, color: '#7dd3fc', born: now, dur: 210 });
        continue;
      }

      const curDist = Math.abs(def.x - atk.x);
      const spReach = atk.typeKey === 'weight' ? 540 : (atk.typeKey === 'speed' ? 520 : 480);
      const reach =
        atkAct.kind === 'sp' ? spReach :
        atkAct.kind === 'kick' ? (!atk.grounded ? 420 : 365) :
        atkAct.kind === 'throw' ? 320 :
        atkAct.kind === 'upper' ? 335 : 325;
      if (curDist > reach) {
        if (atkAct.kind === 'sp' && atk.typeKey === 'weight') {
          atkAct.hitResolved = true;
          this.activateWeightArmor(atk, now);
        }
        continue;
      }

      atkAct.hitResolved = true;
      const defAct = def.action;
      const defGuarding = Boolean(defAct && defAct.kind === 'guard' && defPh.phase === 'active');
      const defStrongWindup = Boolean(defAct && (defAct.kind === 'kick' || defAct.kind === 'throw') && defPh.phase === 'startup');
      const defCharging = Boolean(def.chargingMove);
      const defAirHeight = Math.max(0, (FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45) - def.y);
      const defThrowInvuln = Boolean(
        (defAct && defAct.kind === 'upper' && (defPh.phase === 'active' || !def.grounded)) ||
        (!def.grounded && defAirHeight >= 22)
      );

      // --- パターンA：弱攻撃（パンチ／跳びアッパー） vs ガード → 通常ガードは完全0ダメージ受けきり！ジャストガード(220ms)時のみ反撃カウンター!! ---
      if ((atkAct.kind === 'punch' || atkAct.kind === 'upper') && defGuarding) {
        const guardElapsed = Math.max(0, now - defAct.startAt);
        const justWin = defAct.justWindowMs || 220;
        const isJustParry = guardElapsed <= justWin;
        const dir = atk.x >= def.x ? 1 : -1;
        const mx = (atk.x + def.x) * 0.5;
        const my = (atk.y + def.y) * 0.5 - 24;

        if (!isJustParry) {
          // 通常ガード（長押し後半）：パンチ／アッパーを完全ノーダメージ（0HP）で受けきり＆押し返し！
          atk.vx = dir * 6.8;
          def.vx = -dir * 3.8;
          this.addSpGauge(def, 4);
          this.addSpGauge(atk, 2);
          this.flashes.push({ x: def.x + def.facing * 42, y: my, born: now, size: 170, style: 'parry', facing: def.facing });
          this.shockRings.push({ x: def.x + def.facing * 42, y: my, maxR: 118, color: '#38bdf8', born: now, dur: 250 });
          this.spawnBurst(mx, my, '#38bdf8', 12);
          this.hitStopUntil = now + 60;
          playSE('bumper', 0.76);
          continue;
        }

        defAct.counterTriggered = true;
        this.statsCounters[def.owner].counters++;
        const isDefWeight = def.typeKey === 'weight';
        const isDefRoll = def.typeKey === 'roll';
        const atkHasArmor = now < (atk.armorUntil || 0);
        // ガード動作・挙動は全タイプ統一しつつ、ジャスト反撃の威力(WEIGHT)・SP回収(ROLL)の個性は維持！
        const rawCounterDmg = isDefWeight ? 11 : 9;
        const counterDmg = Math.max(4, Math.round(rawCounterDmg * (atkHasArmor ? 0.65 : 1.0)));

        atk.hp = Math.max(0, atk.hp - counterDmg);
        atk.hpPopAt = now;
        atk.hurtUntil = now + (atkHasArmor ? 320 : 680);
        atk.stunUntil = now + (atkHasArmor ? 140 : 380);
        atk.action = null;
        atk.punchComboStep = 0;
        atk.punchComboUntil = 0;

        const kb = (11.5 * (isDefWeight ? 1.25 : 1.0)) * (this.stageMode === 'ice' ? 1.32 : 1.0) * (atkHasArmor ? 0.45 : 1.0);
        atk.vx = dir * kb;
        atk.vy = -4.2 * (atkHasArmor ? 0.4 : 1.0);
        atk.angVel = dir * 0.14;

        this.addSpGauge(def, isDefRoll ? 16 : 14);
        this.addSpGauge(atk, 3);

        this.flashes.push({ x: def.x + def.facing * 45, y: my, born: now, size: 285, style: 'parry', facing: def.facing });
        this.shockRings.push({ x: def.x + def.facing * 45, y: def.y - 22, maxR: 185, color: '#38bdf8', born: now, dur: 360 });
        this.shockRings.push({ x: def.x + def.facing * 45, y: def.y - 22, maxR: 120, color: '#ffe047', born: now, dur: 280 });
        this.spawnBurst(mx, my, '#38bdf8', 22);
        this.spawnBurst(mx, my, '#ffe047', 12);
        this.addPopup('COUNTER!!', mx, my - 42, '#38bdf8');

        if (atk.hp <= 0) {
          this.triggerRoundKO(def, atk, mx, my, Math.atan2(-0.25, dir), '#38bdf8', now);
        } else {
          this.hitStopUntil = now + 120;
          this.camShake?.add(0.65, dir, -0.3, 11);
          playSE('confirm_big', 0.98);
          playSE('bumper', 0.85);
        }
        continue;
      }

      // --- パターンB-1：強長押し「投げ」 → ガード一撃貫通！（ただし跳びアッパー上昇中・空中相手はスカる！） ---
      if (atkAct.kind === 'throw') {
        if (defThrowInvuln) {
          playSE('cursor', 0.55);
          this.spawnBurst(atk.x + atk.facing * 68, atk.y - 12, '#c084fc', 8);
          continue;
        }
        if (defGuarding) {
          this.statsCounters[atk.owner].guardBreaks++;
          def.guardReleasedAt = now;
        }
        this.startQuickThrow(atk, def, defGuarding, now);
        continue;
      }

      // --- パターンB-2：強単押し「キック」 vs ガード → 1発目でシールドにヒビ（0HP）、2発目で完全破壊BREAK!! ---
      if (atkAct.kind === 'kick' && defGuarding) {
        const dir = def.x >= atk.x ? 1 : -1;
        const mx = (atk.x + def.x) * 0.5;
        const my = (atk.y + def.y) * 0.5 - 24;
        if ((def.guardHp || 2) > 1) {
          def.guardHp = 1;
          def.guardRegenProgress = 0;
          def.guardCrackedAt = now;
          def.vx = dir * 10.2;
          atk.vx = -dir * 4.4;
          this.addSpGauge(atk, 5);
          this.addSpGauge(def, 3);
          this.flashes.push({ x: mx, y: my, born: now, size: 225, style: 'kick', facing: dir });
          this.shockRings.push({ x: def.x + def.facing * 35, y: my, maxR: 145, color: '#ff9f1c', born: now, dur: 280 });
          this.spawnShatterShards(def.x + def.facing * 32, my, '#7dd3fc', 6);
          this.spawnBurst(mx, my, '#ff9f1c', 16);
          this.addPopup('CRACK!', mx, my - 40, '#ff9f1c');
          this.hitStopUntil = now + 88;
          this.camShake?.add(0.45, dir, -0.2, 8);
          playSE('wall_break', 0.72);
          continue;
        }
        // 2発目命中：シールド完全粉砕 BREAK!! → 2.5秒ピヨリスタン状態！
        def.guardHp = 0;
        def.guardRegenProgress = 0;
        def.guardResetAt = now + 2500;
        def.guardReleasedAt = now + 2500;
        this.statsCounters[atk.owner].guardBreaks++;
        this.applyDirectHit(atk, def, 'guard_break', now);
        continue;
      }

      // --- パターンC：無防備タメ中の潰し ＆ アッパー着地狩り／SPガード後大スキ／ガブレピヨリへの確定反撃PUNISH!! ---
      const isSpGuardPunish = Boolean(now <= (def.spBlockedPunishUntil || 0));
      const isGuardBreakPunish = Boolean(now < (def.guardBreakStunUntil || 0));
      const isUpperPunish = Boolean(def.upperWhiffVulnerable || now <= (def.upperLandingPunishUntil || 0) || isSpGuardPunish || isGuardBreakPunish);
      if (isUpperPunish && atkAct.kind !== 'sp') {
        def.upperWhiffVulnerable = false;
        def.upperLandingPunishUntil = 0;
        def.spBlockedPunishUntil = 0;
        def.guardBreakStunUntil = 0;
        this.statsCounters[atk.owner].counters++;
        if (atkAct.kind === 'upper') {
          atkAct.upperHitConfirm = true;
          atk.upperWhiffVulnerable = false;
          atk.airKickReadyUntil = now + 1350;
          def.upperJuggledUntil = now + 1350;
        }
        this.applyDirectHit(atk, def, atkAct.kind === 'upper' ? 'upper' : atkAct.kind, now, null, { isUpperPunish: true });
        continue;
      }
      if (defCharging) {
        def.chargingMove = null;
        this.statsCounters[atk.owner].counters++;
        if (atkAct.kind === 'upper') {
          atkAct.upperHitConfirm = true;
          atk.upperWhiffVulnerable = false;
          atk.airKickReadyUntil = now + 1350;
          def.upperJuggledUntil = now + 1350;
        }
        this.applyDirectHit(atk, def, atkAct.kind === 'upper' ? 'upper_interrupt' : 'interrupt', now);
        continue;
      }
      if ((atkAct.kind === 'punch' || atkAct.kind === 'upper') && defStrongWindup) {
        this.statsCounters[atk.owner].counters++;
        if (atkAct.kind === 'upper') {
          atkAct.upperHitConfirm = true;
          atk.upperWhiffVulnerable = false;
          atk.airKickReadyUntil = now + 1350;
          def.upperJuggledUntil = now + 1350;
        }
        this.applyDirectHit(atk, def, atkAct.kind === 'upper' ? 'upper_interrupt' : 'interrupt', now);
        continue;
      }

      // --- パターンD：案A スト6式タイプ別SP必殺技（完全無敵＆ガードで防げる読み合い＋確反PUNISH!!） ---
      if (atkAct.kind === 'sp') {
        // 万が一相手も同時にSP発生中／発動中だった場合は、ゲージ消費済みSPを消滅させず必ずSP CLASH!!で相殺！
        if (defAct && defAct.kind === 'sp' && !defAct.hitResolved && !defAct.spBlocked) {
          defAct.hitResolved = true;
          this.executeSpClash(atk, def, now);
          return;
        }
        if (defGuarding) {
          this.resolveSpBlocked(atk, def, atkAct, now);
          continue;
        }
        this.statsCounters[atk.owner].spHits++;
        this.executeTypeSpHit(atk, def, now, Boolean(atkAct.isCriticalSp));
        continue;
      }

      // --- パターンE：通常命中（パンチ3連／跳びアッパー打ち上げ／キック） ---
      if (atkAct.kind === 'upper') {
        atkAct.upperHitConfirm = true;
        atk.upperWhiffVulnerable = false;
        atk.airKickReadyUntil = now + 1350;
        def.upperJuggledUntil = now + 1350;
      }
      const hitKind = atkAct.kind === 'punch' ? `punch_${atkAct.comboStep || 0}` : atkAct.kind;
      this.applyDirectHit(atk, def, hitKind, now);
    }
  }

  startQuickThrow(attacker, victim, brokeGuard, now) {
    if (attacker.owner === 'p1') {
      this.cpuRecentFoeThrows.push(now);
      if (this.cpuRecentFoeThrows.length > 8) this.cpuRecentFoeThrows.shift();
    }
    victim.guardBreakStunUntil = 0;
    victim.action = null;
    victim.vx = 0;
    victim.vy = 0;
    attacker.vx = 0;
    attacker.vy = 0;
    if (brokeGuard) {
      this.spawnShatterShards(victim.x, victim.y - 14, '#38bdf8', 12);
    }
    this.activeThrow = {
      attacker,
      victim,
      startAt: now,
      dur: 340,
      lastTickAt: now,
      isNormalThrow: true,
      brokeGuard
    };
    playSE('confirm_big', 0.88);
    this.shockRings.push({ x: (attacker.x + victim.x) * 0.5, y: victim.y - 18, maxR: 135, color: '#ff9f1c', born: now, dur: 260 });
  }

  activateWeightArmor(actor, now) {
    actor.armorUntil = now + 4600;
    this.shockRings.push({ x: actor.x, y: FLOOR_Y - 16, maxR: 250, color: '#22c55e', born: now, dur: 460 });
    this.shockRings.push({ x: actor.x, y: actor.y - 12, maxR: 175, color: '#86efac', born: now, dur: 360 });
    this.spawnBurst(actor.x, FLOOR_Y - 18, '#4ade80', 26);
  }

  resolveSpBlocked(attacker, defender, atkAct, now) {
    // 案A：スト6式SPガード読み合い（非致死削り最大6HP＋シールドにヒビ＋攻撃側に大スキ確反PUNISH!!）
    const dir = defender.x >= attacker.x ? 1 : -1;
    const mx = (attacker.x + defender.x) * 0.5;
    const my = (attacker.y + defender.y) * 0.5 - 24;

    const chipDmg = defender.hp > 1 ? Math.min(defender.hp - 1, 5) : 0;
    if (chipDmg > 0) {
      defender.hp = Math.max(1, defender.hp - chipDmg);
      defender.hpPopAt = now;
    }
    if ((defender.guardHp || 2) > 1) {
      defender.guardHp = 1;
      defender.guardRegenProgress = 0;
      defender.guardCrackedAt = now;
    }

    // ガード側がすぐ確定反撃できる間合いに押し留める
    defender.vx = dir * 7.6;
    attacker.vx = -dir * 4.2;
    this.addSpGauge(defender, 8);

    // SP側へ明確な確定反撃ウィンドウ（ガードされた瞬間に無敵終了→約0.62秒の大硬直！）
    atkAct.spBlocked = true;
    atkAct.activeMs = Math.max(1, (now - atkAct.startAt) - atkAct.startupMs);
    atkAct.recoveryMs = Math.max(atkAct.recoveryMs || 220, 620);
    attacker.spBlockedPunishUntil = now + 680;
    if (defender.action && defender.action.kind === 'guard') {
      defender.action.spGuardCancelReady = true;
    }

    this.flashes.push({ x: defender.x + defender.facing * 42, y: my, born: now, size: 250, style: 'parry', facing: defender.facing });
    this.shockRings.push({ x: defender.x + defender.facing * 42, y: my, maxR: 185, color: '#38bdf8', born: now, dur: 340 });
    this.shockRings.push({ x: defender.x + defender.facing * 42, y: my, maxR: 120, color: '#ffe047', born: now, dur: 260 });
    this.spawnShatterShards(defender.x + defender.facing * 36, my, '#7dd3fc', 8);
    this.spawnBurst(mx, my, '#38bdf8', 22);
    this.addPopup('SP GUARD!', mx, my - 46, '#38bdf8');
    this.hitStopUntil = now + 135;
    this.camShake?.add(0.68, dir, -0.25, 11);
    playSE('bumper', 0.98);
    playSE('wall_break', 0.65);
  }

  executeSpClash(actorA, actorB, now) {
    // 案A：スト6式「暗転返し」ダブルSP相殺クラッシュ!!（双方0ダメ＋豪快吹っ飛び＋SP22%還元！）
    const mx = (actorA.x + actorB.x) * 0.5;
    const my = (actorA.y + actorB.y) * 0.5 - 24;
    const pushDir = actorB.x >= actorA.x ? 1 : -1;
    actorA.action = null;
    actorB.action = null;
    actorA.vx = -pushDir * 16.0;
    actorB.vx = pushDir * 16.0;
    actorA.vy = -4.6;
    actorB.vy = -4.6;
    actorA.grounded = false;
    actorB.grounded = false;
    this.addSpGauge(actorA, 12);
    this.addSpGauge(actorB, 12);
    this.hitStopUntil = now + 185;
    this.camShake?.add(0.95, 0, -1, 16);
    playSE('hit_heavy', 1.0);
    playComicFoley('finish_zoom', 0.78);
    this.flashes.push({ x: mx, y: my, born: now, size: 360, style: 'sp' });
    this.shockRings.push({ x: mx, y: my, maxR: 265, color: '#ffe047', born: now, dur: 440 });
    this.shockRings.push({ x: mx, y: my, maxR: 185, color: '#38bdf8', born: now, dur: 360 });
    this.spawnBurst(mx, my, '#ffe047', 30);
    this.spawnBurst(mx, my, '#38bdf8', 20);
    this.addPopup('SP CLASH!!', mx, my - 48, '#ffe047');
    battleShaderFX.triggerShockwave({
      normX: Math.max(0.1, Math.min(0.9, mx / WORLD_W)),
      normY: Math.max(0.1, Math.min(0.9, my / WORLD_H)),
      strength: 1.32,
      chroma: 1.35,
      rainbow: 1.0,
      durationMs: 460
    });
  }

  executeTypeSpHit(attacker, victim, now, isCriticalSp = false) {
    const tk = attacker.typeKey;
    const spExtra = { isCriticalSp: Boolean(isCriticalSp) };
    if (tk === 'weight') {
      this.activateWeightArmor(attacker, now);
      this.applyDirectHit(attacker, victim, 'sp_weight', now, null, spExtra);
      return;
    }
    if (tk === 'speed') {
      const dir = victim.x >= attacker.x ? 1 : -1;
      attacker.x = Math.max(this.arena.left + 20, Math.min(this.arena.right - 20, victim.x - dir * 130));
      attacker.vx = 0;
      victim.vx = 0;
      victim.vy = 0;
      victim.action = null;
      victim.stunUntil = now + 760;
      victim.hurtUntil = now + 1100;
      // v14.7 SPEED SP「音速メテオラッシュ」：総威力完全維持のままヒット数を2倍（4連打→8連打：高速7連打＋〆1発）！
      // 通常時：ラッシュ計12HP([2,2,2,2,2,1,1])＋〆11HP＝計23HP / RAGE時：ラッシュ計15HP([2,2,2,2,2,2,3])＋〆13HP＝計28HP
      const hitDamages = isCriticalSp ? [2, 2, 2, 2, 2, 2, 3] : [2, 2, 2, 2, 2, 1, 1];
      this.activeRush = {
        attacker,
        victim,
        dir,
        startAt: now,
        hitsDone: 0,
        totalHits: hitDamages.length,
        hitDamages,
        nextHitAt: now,
        isCriticalSp: Boolean(isCriticalSp)
      };
      return;
    }
    if (tk === 'roll') {
      victim.action = null;
      victim.vx = 0;
      victim.vy = 0;
      attacker.vx = 0;
      attacker.vy = 0;
      this.activeThrow = {
        attacker,
        victim,
        startAt: now,
        dur: 680,
        lastTickAt: now,
        isCriticalSp: Boolean(isCriticalSp)
      };
      playSE('confirm_big', 0.95);
      this.shockRings.push({ x: attacker.x, y: attacker.y - 20, maxR: 170, color: '#c084fc', born: now, dur: 360 });
      this.spawnBurst(attacker.x, attacker.y - 20, '#c084fc', 16);
      return;
    }
    this.applyDirectHit(attacker, victim, 'sp_power', now, null, spExtra);
  }

  updateActiveSpSequences(now) {
    // 1) SPEED「音速メテオラッシュ」超高速8連打コンボ（7連打＋〆1発・総威力完全維持）＋SP10%還元！
    if (this.activeRush) {
      const r = this.activeRush;
      if (this.finished || r.victim.hp <= 0) {
        this.activeRush = null;
      } else if (now >= r.nextHitAt) {
        if (r.hitsDone < r.totalHits) {
          const hitIdx = r.hitsDone;
          r.hitsDone++;
          r.nextHitAt = now + 54;
          const rawMicro = Array.isArray(r.hitDamages)
            ? (r.hitDamages[hitIdx] ?? 2)
            : (r.isCriticalSp ? 2 : 2);
          const microDmg = Math.min(Math.max(0, r.victim.hp - 1), rawMicro); // 〆のアッパーで気持ちよくKOさせるため1HP残し！
          r.victim.hp = Math.max(1, r.victim.hp - microDmg);
          r.victim.hpPopAt = now;
          r.victim.hurtUntil = now + 720;
          r.victim.stunUntil = now + 420;
          // 7連打で綺麗に45pxほど浮き上がるテンポ＆ヒットごとに左右斜めから高速乱打ワープ！
          const liftPx = r.hitsDone * 6.5;
          r.victim.y = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45 - liftPx;
          r.victim.angle = (r.hitsDone % 2 === 0 ? -1 : 1) * 0.16;
          const sideSign = (r.hitsDone % 2 === 0 ? -1 : 1);
          const sideDist = 116 + (r.hitsDone % 3) * 14;
          const sideX = r.victim.x + sideSign * sideDist;
          r.attacker.x = Math.max(this.arena.left + 15, Math.min(this.arena.right - 15, sideX));
          r.attacker.y = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45 - Math.max(0, liftPx - 10);
          r.attacker.facing = r.victim.x >= r.attacker.x ? 1 : -1;
          // 連打中もパンチ／キック／アッパーの技ポーズを交互に切り替えて躍動感ある8連ラッシュ演出！
          const rushPoseKinds = ['punch', 'kick', 'punch', 'upper', 'punch', 'kick', 'sp'];
          const poseKind = rushPoseKinds[(r.hitsDone - 1) % rushPoseKinds.length];
          r.attacker.action = {
            kind: poseKind,
            startAt: now - 80,
            startupMs: 0,
            activeMs: 140,
            recoveryMs: 60,
            totalMs: 200,
            comboStep: (r.hitsDone - 1) % 3,
            hitResolved: true,
            isCriticalSp: Boolean(r.isCriticalSp)
          };
          r.attacker.comboCount = Math.min(99, (r.attacker.comboCount || 0) + 1);
          r.victim.lastHitAt = now;
          this.statsCounters[r.attacker.owner].maxCombo = Math.max(
            this.statsCounters[r.attacker.owner].maxCombo,
            r.attacker.comboCount
          );
          if (r.attacker.comboCount >= 2) {
            this.comboBanner[r.attacker.owner] = {
              count: r.attacker.comboCount,
              isAir: false,
              born: now,
              dur: 1450
            };
          }
          playSE('hit', 0.72 + Math.min(0.24, r.hitsDone * 0.032));
          playComboChime(r.hitsDone + 1, 0.52);
          // キャラが粒子で隠れないようスッキリ鋭いヒット閃光＋小粒スパークで爽快な8連打視認性！
          const hitOffX = (r.hitsDone % 2 === 0 ? -24 : 24);
          const hitOffY = -36 + (r.hitsDone % 3) * 18;
          this.flashes.push({ x: r.victim.x + hitOffX, y: r.victim.y + hitOffY, born: now, size: 96 + r.hitsDone * 5, style: 'sp' });
          this.shockRings.push({ x: r.victim.x + hitOffX, y: r.victim.y + hitOffY, maxR: 62 + r.hitsDone * 4, color: r.hitsDone % 2 === 0 ? '#7dd3fc' : '#38bdf8', born: now, dur: 155 });
          this.spawnBurst(r.victim.x + hitOffX, r.victim.y + hitOffY, r.hitsDone % 2 === 0 ? '#e0f2fe' : '#38bdf8', 4);
          this.camShake?.add(0.28, -sideSign, -0.15, 5);
        } else {
          this.activeRush = null;
          r.attacker.y = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;
          r.attacker.facing = r.dir;
          this.addSpGauge(r.attacker, 10);
          this.applyDirectHit(r.attacker, r.victim, 'sp_speed', now, null, { isCriticalSp: Boolean(r.isCriticalSp) });
        }
      }
    }

    // 2) ROLL SP「大回転サイクロン投げ」＆ 強長押し「投げ」（持ち上げ→叩きつけ！）
    if (this.activeThrow) {
      const th = this.activeThrow;
      if (this.finished) {
        this.activeThrow = null;
      } else {
        const el = now - th.startAt;
        const p = Math.min(1, el / th.dur);
        if (th.isNormalThrow) {
          // 強長押し投げ：サッと持ち上げて前方へ叩きつけ！
          const arcAng = -Math.PI * 0.15 - p * Math.PI * 0.95;
          const dir = th.attacker.facing || 1;
          th.victim.x = Math.max(this.arena.left, Math.min(this.arena.right, th.attacker.x + dir * Math.cos(arcAng) * 95));
          th.victim.y = th.attacker.y - 68 + Math.sin(arcAng) * 58;
          th.victim.angle = -dir * p * 2.1;
          th.victim.hurtUntil = now + 350;
          th.attacker.angle = dir * (p - 0.35) * 0.32;
          if (p >= 1) {
            this.activeThrow = null;
            th.attacker.angle = 0;
            th.attacker.action = null;
            th.attacker.cooldownUntil = Math.max(th.attacker.cooldownUntil || 0, now + 160);
            th.victim.x = Math.max(this.arena.left + 20, Math.min(this.arena.right - 20, th.attacker.x + dir * 125));
            th.victim.y = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45 - 12;
            this.applyDirectHit(th.attacker, th.victim, 'throw', now, dir);
          }
        } else {
          const spinAng = p * Math.PI * 6;
          const orbitR = 96;
          th.victim.x = Math.max(this.arena.left, Math.min(this.arena.right, th.attacker.x + Math.cos(spinAng) * orbitR));
          th.victim.y = th.attacker.y - 38 + Math.sin(spinAng) * 32;
          th.victim.angle = spinAng * 1.4;
          th.victim.hurtUntil = now + 400;
          th.attacker.angle = Math.sin(spinAng) * 0.18;
          if (now - th.lastTickAt >= 125) {
            th.lastTickAt = now;
            playSE('cursor', 0.82);
            this.spawnBurst(th.victim.x, th.victim.y, '#c084fc', 7);
          }
          if (p >= 1) {
            this.activeThrow = null;
            th.attacker.angle = 0;
            const throwDir = th.attacker.x >= CENTER_X ? -1 : 1;
            th.attacker.facing = throwDir;
            th.victim.x = Math.max(this.arena.left + 20, Math.min(this.arena.right - 20, th.attacker.x + throwDir * 115));
            th.victim.y = th.attacker.y - 24;
            this.applyDirectHit(th.attacker, th.victim, 'sp_roll', now, throwDir, { isCriticalSp: Boolean(th.isCriticalSp) });
          }
        }
      }
    }
  }

  applyDirectHit(attacker, victim, hitType, now, forcedDir = null, extra = {}) {
    const isUpperPunish = Boolean(extra?.isUpperPunish);
    const isSp = hitType === 'sp' || hitType.startsWith('sp_');
    const isSpPower = hitType === 'sp_power';
    const isSpWeight = hitType === 'sp_weight';
    const isSpSpeed = hitType === 'sp_speed';
    const isSpRoll = hitType === 'sp_roll';
    const isGuardBreak = hitType === 'guard_break';
    const isInterrupt = hitType === 'interrupt' || hitType === 'upper_interrupt';
    const isUpper = hitType === 'upper' || hitType === 'upper_interrupt';
    const isThrow = hitType === 'throw';
    const isKick = hitType === 'kick' || isGuardBreak;
    const isPunchCombo0 = hitType === 'punch_0' || hitType === 'punch';
    const isPunchCombo1 = hitType === 'punch_1';
    const isPunchCombo2 = hitType === 'punch_2';
    const isAtkPower = attacker.typeKey === 'power';
    const defHasArmor = now < (victim.armorUntil || 0);
    // アッパーで打ち上げた相手を空中で追撃するとエリアルボーナス+20%!!
    const isAirJuggle = !isUpper && !isThrow && (
      Boolean(attacker.action?.isAirKick) ||
      (!victim.grounded && (FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45 - victim.y) >= 24) ||
      (!attacker.grounded && now <= (victim.upperJuggledUntil || 0))
    );

    // 殴り3連コンボ進行更新（ゆったり押しても気持ちよく3連が繋がる960ms猶予！）
    if (isPunchCombo0) {
      attacker.punchComboStep = 1;
      attacker.punchComboUntil = now + 960;
    } else if (isPunchCombo1) {
      attacker.punchComboStep = 2;
      attacker.punchComboUntil = now + 960;
    } else if (isPunchCombo2 || isInterrupt || isUpper || isThrow) {
      attacker.punchComboStep = 0;
      attacker.punchComboUntil = 0;
    }

    this.statsCounters[attacker.owner].hits++;
    if (now - victim.lastHitAt < 2300) {
      attacker.comboCount = Math.min(99, (attacker.comboCount || 0) + 1);
      if (attacker.comboCount >= 2) playComboChime(attacker.comboCount, 0.52);
    } else {
      attacker.comboCount = 1;
    }
    this.statsCounters[attacker.owner].maxCombo = Math.max(
      this.statsCounters[attacker.owner].maxCombo,
      attacker.comboCount
    );
    victim.lastHitAt = now;
    // 2ヒット以上でHUD下へ格ゲー風コンボカウンター（2 HITS! / AIR COMBO!）を表示！
    if (attacker.comboCount >= 2) {
      this.comboBanner[attacker.owner] = {
        count: attacker.comboCount,
        isAir: isAirJuggle,
        born: now,
        dur: 1450
      };
    }

    // HP制ダメージ設計（v13.6 スト6準拠棲み分け：弱6→7→11 / アッパー10 / 強キック14 / 強投げ12 / ブレイク17 / SP22〜30）
    const atkPow = attacker.fighter?.stats?.power || 60;
    const powBonus = ((atkPow - 60) / 40) * (isSp ? 3 : 1.5);
    let baseDmg = 6;
    if (isSpPower) baseDmg = 30;
    else if (isSpRoll) baseDmg = 26;
    else if (isSpWeight) baseDmg = 22;
    else if (isSpSpeed) baseDmg = 11;
    else if (isSp) baseDmg = 24;
    else if (isGuardBreak) baseDmg = 17;
    else if (isThrow) baseDmg = 12;
    else if (isInterrupt) baseDmg = isUpper ? 14 : 12;
    else if (isKick) baseDmg = 14;
    else if (isUpper) baseDmg = 10;
    else if (isPunchCombo2) baseDmg = 11;
    else if (isPunchCombo1) baseDmg = 7;

    const powerPassive = (!isSp && isAtkPower) ? (isGuardBreak || isThrow ? 1.28 : 1.22) : 1.0;
    const airMult = isAirJuggle ? 1.20 : 1.0;
    const punishMult = isUpperPunish ? 1.15 : 1.0;
    const criticalSpMult = (isSp && extra?.isCriticalSp) ? 1.15 : 1.0;
    // POWER SP は金剛スーパーアーマーを貫通！他攻撃はWEIGHTアーマーで35%軽減（0.65倍）
    const armorMult = (defHasArmor && !isSpPower) ? 0.65 : 1.0;
    const dmg = Math.max(4, Math.round((baseDmg + powBonus) * powerPassive * airMult * punishMult * criticalSpMult * armorMult));

    victim.hp = Math.max(0, victim.hp - dmg);
    victim.hpPopAt = now;
    const stunFactor = defHasArmor ? 0.35 : 1.0;
    if (isGuardBreak) {
      // v13.8 ガードブレイク後は2.5秒間（2500ms）完全行動不能のピヨリスタン状態！
      victim.hurtUntil = now + 2500;
      victim.stunUntil = now + 2500;
      victim.guardBreakStunUntil = now + 2500;
      victim.airTechWindowUntil = 0;
      victim.airTechArmedAt = 0;
    } else {
      victim.guardBreakStunUntil = 0;
      victim.hurtUntil = now + Math.round((isSp ? 1100 : (isThrow || isUpper || isPunchCombo2 ? 840 : 540)) * (defHasArmor ? 0.55 : 1.0));
      // v13.6 弱1・2段目ヒット硬直を315msへ延長し、1発目クリーンヒット時は3連目まで確定連続ヒット！（スト6連打キャンセル準拠）
      const baseStunMs = isSp ? 520 : (isThrow || isUpper || isPunchCombo2 ? 430 : (isPunchCombo0 || isPunchCombo1 ? 315 : 220));
      victim.stunUntil = now + Math.round(baseStunMs * stunFactor);
    }
    if (!defHasArmor || isSp || isThrow) {
      victim.action = null;
      victim.punchComboStep = 0;
      victim.punchComboUntil = 0;
    }

    // 地続き格ゲーノックバック（アッパーは高く真上打ち上げ→空中追撃チャンス！投げ＆キックは豪快吹っ飛び＆壁バウンド！）
    const dir = forcedDir !== null ? forcedDir : (victim.x >= attacker.x ? 1 : -1);
    const iceMult = this.stageMode === 'ice' ? 1.35 : 1.0;
    let kbVx = 5.6;
    let kbVy = -2.2;
    if (isSpPower) { kbVx = 24.0; kbVy = -6.5; }
    else if (isSpRoll) { kbVx = 22.0; kbVy = -7.2; }
    else if (isSpWeight) { kbVx = 18.0; kbVy = -9.5; }
    else if (isSpSpeed) { kbVx = 17.5; kbVy = -11.5; }
    else if (isGuardBreak) { kbVx = 19.5; kbVy = -6.8; }
    else if (isThrow) { kbVx = 18.5; kbVy = -8.0; }
    else if (isUpper) { kbVx = 2.6; kbVy = -14.2; }
    else if (isPunchCombo2) { kbVx = 18.2; kbVy = -6.4; }
    else if (isPunchCombo1) { kbVx = 7.4; kbVy = -3.0; }
    else if (isInterrupt) { kbVx = 13.5; kbVy = -4.8; }
    else if (isKick) { kbVx = isAirJuggle ? 17.5 : 15.2; kbVy = isAirJuggle ? -3.4 : -5.6; }

    victim.vx = dir * kbVx * iceMult * (defHasArmor ? 0.42 : 1.0);
    victim.vy = kbVy * (defHasArmor ? 0.40 : 1.0);
    victim.grounded = false;
    victim.angVel = dir * Math.min(0.28, 0.08 + kbVx * 0.008) * (defHasArmor ? 0.3 : 1.0);

    // v13.4/v13.8 受身ガード（TECH!）＆自動ハメ防止：
    // ・相手の攻撃（アッパー単発・空中強・キック・投げ・3連〆・SP等）で空中に浮いたときは基本いつでも受身ガード可能！（ガブレピヨリ中は不可）
    // ・アッパー⇒空中強（エリアル〆）時は滞空解除＋自動追撃無敵で無限ループも完全防止！
    if (victim.hp > 0 && !isGuardBreak) {
      if (isAirJuggle) {
        victim.upperJuggledUntil = 0;
        victim.airComboInvulnUntil = now + 820;
        victim.airTechWindowUntil = now + 760;
        victim.airTechArmedAt = now;
      } else if (kbVy <= -3.0) {
        victim.airTechWindowUntil = now + 920;
        victim.airTechArmedAt = now;
      }
    }

    // v13.3 SP蓄積抑制（SP連射ゲー防止：1ラウンドに1回前後の切り札テンポ！）
    const atkSpGain = isSp ? 0 : (isGuardBreak || isThrow ? 11 : (isInterrupt || isUpper ? 9 : (isPunchCombo2 ? 7 : (isKick ? 6 : 5))));
    const defSpGain = isSp ? Math.min(12, Math.round(dmg * 0.40)) : Math.round(dmg * 0.45);
    this.addSpGauge(attacker, atkSpGain);
    this.addSpGauge(victim, defSpGain);

    const mx = (attacker.x + victim.x) * 0.5;
    const my = (attacker.y + victim.y) * 0.5 - 24;
    const spColor = attacker.typeProfile?.color || '#ffe047';

    // 文字ポップは決まり手（PUNISH / BREAK / THROW / COUNTER）の1ワードのみに絞り、通常ヒットはVFXで直感表現！
    if (isUpperPunish) {
      this.addPopup('PUNISH!!', mx, my - 44, '#ff4d00');
      this.shockRings.push({ x: mx, y: my, maxR: 205, color: '#ff4d00', born: now, dur: 380 });
    } else if (isGuardBreak) {
      this.addPopup('BREAK!!', mx, my - 42, '#ff7b00');
      this.spawnShatterShards(victim.x, victim.y - 14, '#38bdf8', 14);
    } else if (isThrow) {
      this.addPopup('THROW!!', mx, my - 42, '#ff9f1c');
    } else if (isInterrupt) {
      this.addPopup('COUNTER!!', mx, my - 42, '#ff2d78');
    } else if (defHasArmor) {
      this.shockRings.push({ x: victim.x, y: victim.y - 12, maxR: 125, color: '#4ade80', born: now, dur: 280 });
    }

    const flashStyle = isSp ? 'sp' : (isGuardBreak || isThrow ? 'break' : (isInterrupt ? 'parry' : (isKick ? 'kick' : 'punch')));
    const flashSz = isSp ? 340 : (isGuardBreak || isThrow ? 290 : (isUpper || isPunchCombo2 ? 275 : (isKick ? 255 : (isPunchCombo1 ? 225 : 200))));
    this.flashes.push({ x: mx, y: my, born: now, size: flashSz, style: flashStyle, facing: dir, rot: (Math.random() - 0.5) * 0.4 });
    this.spawnBurst(mx, my, isSp ? spColor : (isGuardBreak || isThrow ? '#ff7b00' : (isUpper ? '#ffe047' : (isKick ? '#ff9f1c' : '#ff2d78'))), isSp ? 30 : (isGuardBreak || isThrow || isUpper || isPunchCombo2 ? 24 : 15));
    if (isSp || isGuardBreak || isThrow || isUpper || isPunchCombo2 || victim.hp <= 0) {
      this.shockRings.push({ x: mx, y: my, maxR: isSp ? 235 : (isPunchCombo2 || isUpper ? 175 : 185), color: isSp ? spColor : (isPunchCombo2 || isUpper ? '#ff2d78' : '#ff7b00'), born: now, dur: 380 });
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, mx / WORLD_W)),
        normY: Math.max(0.1, Math.min(0.9, my / WORLD_H)),
        strength: (isSp || victim.hp <= 0) ? 1.25 : 0.88,
        chroma: (isSp || victim.hp <= 0) ? 1.3 : 0.9,
        rainbow: isSp ? 1.0 : 0.72,
        durationMs: 400
      });
    }

    // HP0 到達 → 100%確定のドラマチックKOフィニッシュズーム発動！
    if (victim.hp <= 0) {
      this.triggerRoundKO(attacker, victim, mx, my, Math.atan2(kbVy, dir * kbVx), isSp ? spColor : '#ff2442', now);
    } else {
      playSE(isSp || isUpperPunish || isGuardBreak || isThrow || isUpper || isPunchCombo2 || isKick ? 'hit_heavy' : 'hit', 1.0);
      this.hitStopUntil = now + (isSp ? 155 : (isUpperPunish ? 135 : (isGuardBreak || isThrow ? 120 : (isUpper || isPunchCombo2 ? 95 : (isKick ? 75 : 48)))));
      this.camShake?.add(isSp ? 0.90 : (isUpperPunish ? 0.78 : (isGuardBreak || isThrow ? 0.72 : (isUpper || isPunchCombo2 ? 0.62 : 0.42))), dir, -0.35, isSp ? 16 : (isUpperPunish ? 14 : (isUpper || isPunchCombo2 ? 12 : 9)));
    }
  }

  triggerRoundKO(winner, loser, fx, fy, impactAng, accentCol, now) {
    if (this.finished || now < this.roundPauseUntil) return;
    loser.hp = 0;
    loser.action = null;
    loser.chargingMove = null;
    loser.bufferedInput = null;
    loser.hurtUntil = now + 2400;
    loser.stunUntil = now + 2400;
    winner.action = null;
    winner.chargingMove = null;
    winner.bufferedInput = null;

    if (winner.owner === 'p1') this.p1Wins++;
    else this.p2Wins++;

    const blowDir = loser.x >= winner.x ? 1 : -1;
    const winnerName = winner.owner === 'p1' ? this.p1Name : this.p2Name;
    const loserName = loser.owner === 'p1' ? this.p1Name : this.p2Name;

    // ストリートファイター風スローモーションKO吹っ飛びシーケンス（誰がKOされたか一目でわかる！）
    this.koSequence = {
      winner,
      loser,
      winnerName,
      loserName,
      dir: blowDir,
      impactX: fx,
      impactY: fy,
      accentCol: accentCol || '#ff2442',
      startAt: now,
      freezeMs: 185,
      slowMoMs: 1180,
      launched: false,
      bouncedFloor: false,
      lastTrailAt: 0
    };

    // ドラマチックKOスロー＆敗者ロックオンズーム
    this.finishZoom = {
      x: loser.x,
      y: loser.y - 18,
      trackLoser: true,
      impactAng,
      startAt: now,
      zoomInMs: 95,
      freezeMs: 920,
      releaseMs: 340,
      dur: 1355,
      accentCol: accentCol || '#ff2442'
    };
    this.koBanner = {
      text: 'K.O.!!',
      winnerName,
      loserName,
      winnerOwner: winner.owner,
      loserOwner: loser.owner,
      born: now,
      dur: 1580
    };
    this.hitStopUntil = now + 185;
    this.camShake?.add(0.95, Math.cos(impactAng), Math.sin(impactAng), 16);
    playComicFoley('finish_zoom', 1.0);
    playSE('hit_heavy', 0.55);
    this.spawnBurst(fx, fy, '#ffe047', 34);
    this.spawnBurst(fx, fy, accentCol || '#ff2442', 24);
    this.shockRings.push({ x: loser.x, y: loser.y - 16, maxR: 260, color: '#ff2442', born: now, dur: 540 });
    // K.O.!! 巨大ロゴに被る実況バナーは出さず、視覚演出に集中させる！

    if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
      this.finished = true;
      this.notifySpUI();
      setBgmIntensity('normal');
      this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
      const p1Won = this.p1Wins >= this.targetWins;
      const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
      this.callbacks.onHighlight?.('climax', '③ ぼこすかタイマンバトルで豪快K.O.決着!!', 500);
      // スローモーションKO吹っ飛び＆HP0完全到達をたっぷり見せてから統一FINISH演出＆リザルトへ
      this.roundTimer = this.timers.setTimeout(() => {
        if (this.running) {
          this.callbacks.onFinish?.(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
        }
      }, 1380);
    } else {
      playSE('cheer_round', 0.86);
      this.roundPauseUntil = now + 1820;
      this.notifySpUI();
      this.roundTimer = this.timers.setTimeout(() => {
        if (!this.finished && this.running) this.resetPositionsForNextRound();
      }, 1740);
    }
  }

  /**
   * 毎フレーム実行（KOスロー・決着後・ヒットストップ中も止めない）：
   * ① 遅延赤ダメージバー(displayHp)を確実にHP実値（KO時は完全0）まで滑らか減少
   * ② ストリートファイター風スローモーションKO吹っ飛び物理を進行
   */
  stepDisplayHpAndKo(now, dt = FIXED_DT) {
    const dtScale = Math.max(0.25, Math.min(2.5, dt / FIXED_DT));
    for (const f of [this.p1, this.p2]) {
      if (!f) continue;
      if (f.displayHp > f.hp) {
        if (f.hp <= 0) {
          // KO時は赤ダメージバーが引っかからずスッキリ完全に0まで落ち切る！
          const koDrain = Math.max(3.2, (f.displayHp - f.hp) * 0.24) * dtScale;
          f.displayHp = Math.max(0, f.displayHp - koDrain);
          if (f.displayHp <= 0.4) f.displayHp = 0;
        } else if (now - (f.hpPopAt || 0) > 220) {
          f.displayHp = Math.max(f.hp, f.displayHp - 1.35 * dtScale);
        }
      } else {
        f.displayHp = f.hp;
      }
      // ガード自然回復：被弾・硬直・ガード継続・ヒットストップ等のあらゆる影響を受けず常に一定スピードで回復！（v13.8: ガブレ時は2.5秒ピヨリと同期！）
      if (!this.readyLocked && !this.finished && now >= (this.roundPauseUntil || 0) && f.hp > 0 && f.guardHp < f.maxGuardHp) {
        const regenDurMs = f.guardHp <= 0 ? 2500 : 2400;
        f.guardRegenProgress = Math.min(1, (f.guardRegenProgress || 0) + dt / regenDurMs);
        if (f.guardRegenProgress >= 1) {
          f.guardHp = f.maxGuardHp;
          f.guardRegenProgress = 0;
          f.guardResetAt = 0;
          this.shockRings.push({ x: f.x, y: f.y - 16, maxR: 112, color: '#7dd3fc', born: now, dur: 260 });
        }
      }
    }

    const ks = this.koSequence;
    if (!ks) return;
    const el = now - ks.startAt;
    if (el < ks.freezeMs) return;

    const restY = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;
    const loser = ks.loser;
    const winner = ks.winner;

    if (!ks.launched) {
      ks.launched = true;
      loser.vx = ks.dir * 16.5;
      loser.vy = -10.8;
      loser.angVel = ks.dir * 0.23;
      loser.grounded = false;
      winner.vx = -ks.dir * 2.2;
      this.shockRings.push({ x: loser.x, y: loser.y - 10, maxR: 220, color: '#ffe047', born: now, dur: 460 });
    }

    // 0.24倍スローモーション物理（敗者が豪快に回転しながら吹っ飛んで床バウンド！）
    const s = 0.24 * dtScale;

    // 勝者はその場で堂々と立ち止まる
    winner.vx *= Math.pow(0.78, s);
    winner.x = Math.max(this.arena.left, Math.min(this.arena.right, winner.x + winner.vx * s));
    if (winner.y < restY) {
      winner.vy += 0.68 * s;
      winner.y = Math.min(restY, winner.y + winner.vy * s);
      if (winner.y >= restY) {
        winner.vy = 0;
        winner.grounded = true;
      }
    }
    winner.angle *= Math.pow(0.66, s);

    // 敗者のスローモーション吹っ飛び
    loser.vy += 0.68 * s;
    loser.x += loser.vx * s;
    loser.y += loser.vy * s;

    // 壁バウンド
    if (loser.x < this.arena.left) {
      loser.x = this.arena.left;
      if (loser.vx < -4.0) {
        loser.vx = Math.abs(loser.vx) * 0.50;
        loser.vy = Math.min(loser.vy, -4.5);
        this.wallImpacts.push({ side: 'left', x: this.arena.left - 18, y: loser.y, born: now, dur: 360 });
        this.spawnBurst(this.arena.left, loser.y, '#ffe047', 16);
      } else {
        loser.vx = 0;
      }
    } else if (loser.x > this.arena.right) {
      loser.x = this.arena.right;
      if (loser.vx > 4.0) {
        loser.vx = -Math.abs(loser.vx) * 0.50;
        loser.vy = Math.min(loser.vy, -4.5);
        this.wallImpacts.push({ side: 'right', x: this.arena.right + 18, y: loser.y, born: now, dur: 360 });
        this.spawnBurst(this.arena.right, loser.y, '#ffe047', 16);
      } else {
        loser.vx = 0;
      }
    }

    // 床バウンド → ダウン静止
    if (loser.y >= restY) {
      loser.y = restY;
      if (!ks.bouncedFloor && Math.abs(loser.vy) > 3.2) {
        ks.bouncedFloor = true;
        loser.vy = -Math.max(4.4, Math.abs(loser.vy) * 0.42);
        loser.vx *= 0.68;
        loser.grounded = false;
        this.spawnBurst(loser.x, FLOOR_Y - 12, '#ffe047', 14);
        playSE('hit', 0.52);
      } else {
        loser.vy = 0;
        loser.grounded = true;
        loser.vx *= Math.pow(0.84, s);
      }
    } else {
      loser.grounded = false;
      loser.vx *= Math.pow(0.985, s);
    }

    const targetDownAng = ks.dir * 1.38;
    if (!loser.grounded) {
      loser.angle = Math.max(-1.48, Math.min(1.48, loser.angle + loser.angVel * s));
    } else {
      loser.angle += (targetDownAng - loser.angle) * Math.min(1, 0.22 * dtScale);
    }

    // スローモーション残像トレイル（吹っ飛ぶ軌跡を鮮明に！）
    if (now - (ks.lastTrailAt || 0) >= 65 && Math.hypot(loser.vx, loser.vy) >= 2.6) {
      ks.lastTrailAt = now;
      this.trails.push({
        fighter: loser.fighter,
        x: loser.x,
        y: loser.y,
        angle: loser.angle,
        facing: loser.facing,
        born: now,
        dur: 340
      });
    }
  }

  triggerQuipBalloon(f, kind, now) {
    const q = sanitizeFighterQuips(f.fighter.quips, f.owner === 'p1' ? 0 : 1);
    const txt = kind === 'hit' ? `「${q.hit}」` : `「${q.attack}」`;
    this.balloons = [{
      owner: f.owner,
      text: txt,
      col: f.owner === 'p1' ? '#0088ff' : '#ff2d78',
      born: now,
      dur: 1150
    }];
  }

  getCpuProfile() {
    if (this.cpuDifficulty === 'weak') {
      return {
        thinkBaseMs: 1220, thinkRandMs: 560, reactDelayMs: 210,
        spUseRate: 0.24, spCutinCounterRate: 0.06, spCutinGuardRate: 0.08,
        reactKickRate: 0.22, reactPunchRate: 0.06, antiGuardRate: 0.22,
        antiThrowRate: 0.24, punishChargeRate: 0.24, neutralGuardRate: 0.04,
        comboFollowRate: 0.22, airKickRate: 0.10, airTechRate: 0.0
      };
    }
    if (this.cpuDifficulty === 'strong') {
      return {
        thinkBaseMs: 500, thinkRandMs: 260, reactDelayMs: 85,
        spUseRate: 0.72, spCutinCounterRate: 0.50, spCutinGuardRate: 0.44,
        reactKickRate: 0.72, reactPunchRate: 0.24, antiGuardRate: 0.76,
        antiThrowRate: 0.80, punishChargeRate: 0.78, neutralGuardRate: 0.05,
        comboFollowRate: 0.78, airKickRate: 0.78, airTechRate: 0.38
      };
    }
    return {
      thinkBaseMs: 840, thinkRandMs: 380, reactDelayMs: 135,
      spUseRate: 0.46, spCutinCounterRate: 0.25, spCutinGuardRate: 0.18,
      reactKickRate: 0.48, reactPunchRate: 0.14, antiGuardRate: 0.48,
      antiThrowRate: 0.56, punishChargeRate: 0.52, neutralGuardRate: 0.04,
      comboFollowRate: 0.48, airKickRate: 0.38, airTechRate: 0.16
    };
  }

  cpuCancelGuardAndAct(kind, now) {
    const cpu = this.p2;
    if (!cpu) return false;
    cpu.guardHeldInput = false;
    if (cpu.action && cpu.action.kind === 'guard') {
      this.releaseGuard('p2', now);
    }
    if (!this.canStartAction(cpu, now, kind)) return false;
    return this.triggerAction('p2', kind, now);
  }

  updateCpuAI(now) {
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished || this.spCutin || this.finishZoom) return;
    if (now < this.roundPauseUntil) return;

    const cpu = this.p2;
    const foe = this.p1;
    const prof = this.getCpuProfile();
    const dist = Math.abs(foe.x - cpu.x);

    // v13.10 安全保証：CPUは絶対に guardHeldInput 押しっぱなしロックにならない！
    if (cpu.guardHeldInput) {
      cpu.guardHeldInput = false;
    }

    // プレイヤーの直近5.5秒の強攻撃（キック＋投げ）＆投げ履歴を学習
    this.cpuRecentFoeThrows = (this.cpuRecentFoeThrows || []).filter((ts) => now - ts <= 5500);
    this.cpuRecentFoeStrongs = (this.cpuRecentFoeStrongs || []).filter((it) => now - it.at <= 5500);
    const foeSpammingThrow = this.cpuRecentFoeThrows.length >= 2;
    const foeSpammingStrong = this.cpuRecentFoeStrongs.length >= 2;
    const guardCracked = (cpu.guardCrackCount || 0) >= 1;

    // 1) 空中受身ガード（TECH!）：同じ空中浮きにつき1回だけ判定し、必ず hold:false（単発受身）で実行！
    if (
      now <= (cpu.airTechWindowUntil || 0) &&
      now >= (cpu.airTechArmedAt || 0) + 220 &&
      (cpu.airTechArmedAt || 0) !== this.aiLastReactedAirTechAt &&
      prof.airTechRate > 0
    ) {
      this.aiLastReactedAirTechAt = cpu.airTechArmedAt || now;
      if (Math.random() < prof.airTechRate) {
        this.triggerAction('p2', 'guard', now, { hold: false });
        this.aiNextThinkAt = Math.max(this.aiNextThinkAt, now + Math.round(prof.thinkBaseMs * 0.45));
        return;
      }
    }
    // 跳びアッパー命中時の空中キック追撃
    if (!cpu.grounded && now <= (cpu.airKickReadyUntil || 0) && this.canStartAction(cpu, now, 'kick') && Math.random() < prof.airKickRate) {
      this.triggerAction('p2', 'kick', now);
      this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.7);
      return;
    }

    // 2) リアルタイム3すくみ割り込み反応（プレイヤーの1行動につき正確に1回・反応ディレイ後に抽選！）
    //    ガード中でも自発解除（cpuCancelGuardAndAct）して弱パンチ／跳びアッパーで強攻撃連打・投げハメを確実に迎撃！
    const foeAct = foe.action;
    const foePh = this.getActionPhase(foe, now);
    const foeCharge = foe.chargingMove;

    if (dist <= 355 && cpu.hp > 0 && now >= (cpu.stunUntil || 0) && now >= (cpu.guardBreakStunUntil || 0)) {
      // 2a) プレイヤーの無防備タメ（投げタメ・アッパータメ）への割り込み
      if (foeCharge && now - foeCharge.startAt >= prof.reactDelayMs && foeCharge.startAt !== this.aiLastReactedFoeActAt) {
        this.aiLastReactedFoeActAt = foeCharge.startAt;
        const isThrowCh = foeCharge.kind === 'throw';
        const reactRate = isThrowCh
          ? Math.min(0.94, prof.antiThrowRate + (foeSpammingThrow || foeSpammingStrong ? 0.22 : 0))
          : prof.punishChargeRate;
        if (Math.random() < reactRate) {
          const counterMove = isThrowCh ? (Math.random() < 0.56 ? 'upper' : 'punch') : 'punch';
          if (this.cpuCancelGuardAndAct(counterMove, now)) {
            this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.72);
            return;
          }
        }
      }

      // 2b) プレイヤーの攻撃予備動作（startup）への3すくみ反応
      if (foeAct && foePh.phase === 'startup' && now - foeAct.startAt >= prof.reactDelayMs && foeAct.startAt !== this.aiLastReactedFoeActAt) {
        this.aiLastReactedFoeActAt = foeAct.startAt;
        if (foeAct.kind === 'kick') {
          const kickCounterRate = Math.min(
            0.94,
            prof.reactKickRate + (foeSpammingStrong ? 0.22 : 0) + (guardCracked ? 0.16 : 0)
          );
          if (Math.random() < kickCounterRate && this.cpuCancelGuardAndAct('punch', now)) {
            this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.72);
            return;
          }
        } else if (foeAct.kind === 'throw') {
          const throwCounterRate = Math.min(
            0.94,
            prof.antiThrowRate + (foeSpammingThrow || foeSpammingStrong ? 0.22 : 0)
          );
          const counterMove = Math.random() < 0.58 ? 'upper' : 'punch';
          if (Math.random() < throwCounterRate && this.cpuCancelGuardAndAct(counterMove, now)) {
            this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.78);
            return;
          }
        } else if (!foeSpammingStrong && !foeSpammingThrow && !guardCracked && (foeAct.kind === 'punch' || foeAct.kind === 'upper')) {
          if (Math.random() < prof.reactPunchRate && this.canStartAction(cpu, now, 'guard')) {
            this.triggerAction('p2', 'guard', now, { hold: false });
            this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.85);
            return;
          }
        }
      }
    }

    if (now < this.aiNextThinkAt) return;

    // 3) 3連パンチ継続（1・2段目ヒット後に難易度に応じた確率で繋ぐ）
    if (cpu.punchComboStep > 0 && now <= (cpu.punchComboUntil || 0) && dist <= 325 && this.canStartAction(cpu, now, 'punch') && Math.random() < prof.comboFollowRate) {
      this.triggerAction('p2', 'punch', now);
      this.aiNextThinkAt = now + 180;
      return;
    }

    // 4) 相手がガードブレイク2.5秒ピヨリスタン中なら確実に大技追撃！
    if (now < (foe.guardBreakStunUntil || 0) && dist <= 360) {
      const bigMove = (cpu.spGauge || 0) >= 100 && this.canStartAction(cpu, now, 'sp')
        ? 'sp'
        : (Math.random() < 0.55 ? 'upper' : 'kick');
      if (this.cpuCancelGuardAndAct(bigMove, now)) {
        this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 0.88);
        return;
      }
    }

    // 5) SP必殺技の発動
    if ((cpu.spGauge || 0) >= 100 && dist <= 420 && Math.random() < prof.spUseRate && this.cpuCancelGuardAndAct('sp', now)) {
      this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 1.2);
      return;
    }

    // 6) 相手がガードを固めているならキック／投げで崩す！
    if (foeAct && foeAct.kind === 'guard' && foePh.phase === 'active' && dist <= 355 && Math.random() < prof.antiGuardRate) {
      const antiGuard = dist <= 310 && Math.random() < 0.45 ? 'throw' : 'kick';
      if (this.cpuCancelGuardAndAct(antiGuard, now)) {
        this.aiNextThinkAt = now + Math.round(prof.thinkBaseMs * 1.02);
        return;
      }
    }

    // 7) 立ち回り攻防（強攻撃連打やガードひび割れ中はガードせず攻撃主体で殴り合う！）
    this.aiNextThinkAt = now + prof.thinkBaseMs + Math.random() * prof.thinkRandMs;
    if (dist <= 350) {
      // 立ち回りターンが来たら、受身着地等で残っていたガードも解除して能動的に攻める
      const r = Math.random();
      const guardThresh = (foeSpammingStrong || foeSpammingThrow || guardCracked) ? 0 : prof.neutralGuardRate;
      if (r < guardThresh) {
        if (this.canStartAction(cpu, now, 'guard')) {
          this.triggerAction('p2', 'guard', now, { hold: false });
        }
      } else if (r < guardThresh + (foeSpammingStrong ? 0.52 : 0.38)) {
        this.cpuCancelGuardAndAct('punch', now);
      } else if (r < guardThresh + (foeSpammingStrong ? 0.76 : 0.56)) {
        this.cpuCancelGuardAndAct('upper', now);
      } else if (r < guardThresh + 0.84) {
        this.cpuCancelGuardAndAct('kick', now);
      } else if (r < 0.96) {
        this.cpuCancelGuardAndAct('throw', now);
      }
    }
  }

  flushPreBufferedGuards(now) {
    if (this.paused || this.readyLocked || this.finished || this.spCutin || this.finishZoom || this.koSequence || now < this.roundPauseUntil) {
      return;
    }
    for (const f of [this.p1, this.p2]) {
      if (!f || f.hp <= 0) continue;
      if (f.bufferedInput?.kind === 'guard') {
        if (now > f.bufferedInput.expiresAt) {
          f.bufferedInput = null;
        } else if (this.canStartAction(f, now, 'guard')) {
          const bi = f.bufferedInput;
          f.bufferedInput = null;
          this.triggerAction(f.owner, 'guard', now, bi.opts);
          continue;
        }
      }
      if (f.guardHeldInput && this.canStartAction(f, now, 'guard')) {
        this.triggerAction(f.owner, 'guard', now, { hold: true, fromBuffer: true });
      }
    }
  }

  stepPhysics(now) {
    this.flushPreBufferedGuards(now);
    // 遅延ダメージ赤バー追従（ガード自然回復は stepDisplayHpAndKo で一切阻害されず一定速度進行！）
    for (const f of [this.p1, this.p2]) {
      if (f.displayHp > f.hp) {
        f.displayHp = Math.max(f.hp, f.displayHp - Math.max(0.45, (f.displayHp - f.hp) * 0.09));
      } else {
        f.displayHp = f.hp;
      }
    }

    if (this.activeRush || this.activeThrow) {
      this.updateActiveSpSequences(now);
      return;
    }

    const restY = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;
    const isIce = this.stageMode === 'ice';
    const dist = Math.abs(this.p2.x - this.p1.x);

    // 1) タイトな格ゲー間合い自動調整（左右に広がりすぎず常に熱い170〜210px圏内で向き合う！）
    for (const [f, foe] of [[this.p1, this.p2], [this.p2, this.p1]]) {
      const inHurt = now < f.stunUntil || now < f.hurtUntil - 240;

      if (f.grounded && !inHurt && f.hp > 0) {
        const dirToFoe = foe.x >= f.x ? 1 : -1;
        f.facing = dirToFoe;
        const spdStat = f.fighter?.stats?.speed || 60;
        const stepSpd = 3.1 + (spdStat / 100) * 1.6;

        const a = f.action;
        const ph = this.getActionPhase(f, now);
        if (f.chargingMove) {
          // 長押しタメ中はその場で踏ん張り無防備姿勢
          f.vx *= isIce ? 0.90 : 0.72;
        } else if (a && ph.phase === 'active' && (a.kind === 'punch' || a.kind === 'kick' || a.kind === 'sp')) {
          const lunge = a.kind === 'kick' ? 5.0 : (a.kind === 'sp' ? 5.2 : 3.2);
          if (dist > 158) f.vx += (dirToFoe * lunge - f.vx) * 0.30;
        } else if (!a) {
          if (dist > 208) {
            f.vx += (dirToFoe * stepSpd - f.vx) * (isIce ? 0.12 : 0.24);
          } else if (dist < 166) {
            f.vx += (-dirToFoe * 2.0 - f.vx) * 0.22;
          } else {
            f.vx *= isIce ? 0.92 : 0.76;
          }
        } else {
          f.vx *= isIce ? 0.92 : 0.78;
        }
      }

      // 重力・移動積分（跳びアッパー命中時の空中コンボ中はフワッと滞空して余裕で空中キックが繋がる！）
      const inAirComboFloat = !f.grounded && f.vy > -2.0 && (
        now <= (f.airKickReadyUntil || 0) ||
        now <= (f.upperJuggledUntil || 0)
      );
      f.vy += inAirComboFloat ? 0.32 : 0.54;
      f.x += f.vx;
      f.y += f.vy;
      // 高跳躍しても上部HUD裏へ消えないソフト天井クッション
      if (f.y < 138) {
        f.y = 138;
        if (f.vy < 0) f.vy *= 0.25;
      }

      // 穴なし・完全地続きアリーナ床！
      if (f.y >= restY) {
        const wasAirborne = !f.grounded;
        f.y = restY;
        f.vy = 0;
        f.grounded = true;
        f.airKickReadyUntil = 0;
        f.upperJuggledUntil = 0;
        f.airTechWindowUntil = 0;
        f.airTechArmedAt = 0;
        if (wasAirborne && f.airComboInvulnUntil > now) {
          // 着地後は180msの安全な起き上がり猶予のみ残し、すぐニュートラルの読み合いへ復帰！
          f.airComboInvulnUntil = Math.min(f.airComboInvulnUntil, now + 180);
        }
        if (wasAirborne && f.upperWhiffVulnerable) {
          f.upperWhiffVulnerable = false;
          f.upperLandingPunishUntil = now + 220;
        }
        if (inHurt) {
          f.vx *= isIce ? 0.94 : 0.82;
        }
      } else {
        f.grounded = false;
        f.vx *= 0.982;
      }

      // 左右画面端＝格ゲー壁バウンド！（文字を出さず壁衝撃波＆火花で直感表現！）
      if (f.x < this.arena.left) {
        f.x = this.arena.left;
        if (f.vx < -9.0) {
          f.vx = Math.abs(f.vx) * 0.52;
          f.vy = Math.min(f.vy, -4.5);
          playSE('wall_break', 0.65);
          this.wallImpacts.push({ side: 'left', x: this.arena.left - 18, y: f.y, born: now, dur: 320 });
          this.shockRings.push({ x: this.arena.left - 12, y: f.y, maxR: 120, color: '#ffe047', born: now, dur: 300 });
          this.spawnBurst(this.arena.left, f.y, '#ffe047', 16);
          this.camShake?.add(0.42, 1, 0, 8);
        } else {
          f.vx = 0;
        }
      } else if (f.x > this.arena.right) {
        f.x = this.arena.right;
        if (f.vx > 9.0) {
          f.vx = -Math.abs(f.vx) * 0.52;
          f.vy = Math.min(f.vy, -4.5);
          playSE('wall_break', 0.65);
          this.wallImpacts.push({ side: 'right', x: this.arena.right + 18, y: f.y, born: now, dur: 320 });
          this.shockRings.push({ x: this.arena.right + 12, y: f.y, maxR: 120, color: '#ffe047', born: now, dur: 300 });
          this.spawnBurst(this.arena.right, f.y, '#ffe047', 16);
          this.camShake?.add(0.42, -1, 0, 8);
        } else {
          f.vx = 0;
        }
      }

      // 回転・姿勢復元
      if (f.hp <= 0) {
        // KOダウン傾き
        const targetAng = f.facing * -1.15;
        f.angle += (targetAng - f.angle) * 0.14;
      } else if (now < f.hurtUntil || !f.grounded) {
        f.angle = Math.max(-0.55, Math.min(0.55, f.angle + f.angVel));
        f.angVel *= 0.92;
      } else {
        f.angle *= 0.74;
        f.angVel = 0;
      }

      // 高速吹っ飛び時の残像
      if (Math.hypot(f.vx, f.vy) >= 10.5 && Math.random() < 0.55) {
        this.trails.push({
          fighter: f.fighter,
          x: f.x,
          y: f.y,
          angle: f.angle,
          facing: f.facing,
          born: now,
          dur: 170
        });
      }
    }

    // キャラ同士が重なりすぎないソフト押し出し
    const curDist = this.p2.x - this.p1.x;
    const minSep = 142;
    if (Math.abs(curDist) < minSep && Math.abs(this.p1.y - this.p2.y) < 110) {
      const sign = curDist >= 0 ? 1 : -1;
      const overlap = (minSep - Math.abs(curDist)) * 0.45;
      this.p1.x = Math.max(this.arena.left, Math.min(this.arena.right, this.p1.x - sign * overlap));
      this.p2.x = Math.max(this.arena.left, Math.min(this.arena.right, this.p2.x + sign * overlap));
    }

    this.resolveCombatStep(now);
  }

  resetPositionsForNextRound() {
    const now = performance.now();
    const restY = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;
    const resetF = (f, x, facing) => {
      f.x = x;
      f.y = restY;
      f.vx = 0;
      f.vy = 0;
      f.angle = 0;
      f.angVel = 0;
      f.facing = facing;
      f.grounded = true;
      f.hp = f.maxHp;
      f.displayHp = f.maxHp;
      f.guardHp = f.maxGuardHp;
      f.guardRegenProgress = 0;
      f.guardReleasedAt = 0;
      f.guardCrackedAt = 0;
      f.guardResetAt = 0;
      f.airKickReadyUntil = 0;
      f.upperJuggledUntil = 0;
      f.airComboInvulnUntil = 0;
      f.airTechWindowUntil = 0;
      f.airTechArmedAt = 0;
      f.guardBreakStunUntil = 0;
      f.upperWhiffVulnerable = false;
      f.upperLandingPunishUntil = 0;
      f.spBlockedPunishUntil = 0;
      f.chargingMove = null;
      if (!this.isOnline && !this.isLocal2P && f.owner === 'p2') {
        f.guardHeldInput = false;
      }
      f.bufferedInput = f.guardHeldInput
        ? { kind: 'guard', opts: { hold: true, fromBuffer: true }, expiresAt: Infinity }
        : null;
      f.action = null;
      f.hurtUntil = 0;
      f.stunUntil = 0;
      f.armorUntil = 0;
      f.cooldownUntil = 0;
      f.comboCount = 0;
    };
    this.currentRound++;
    resetF(this.p1, CENTER_X - 106, 1);
    resetF(this.p2, CENTER_X + 106, -1);
    this.activeThrow = null;
    this.activeRush = null;
    this.finishZoom = null;
    this.koBanner = null;
    this.koSequence = null;
    this.comboBanner = { p1: null, p2: null };
    this.cpuRecentFoeThrows = [];
    this.cpuRecentFoeStrongs = [];
    this.aiLastReactedFoeActAt = 0;
    this.aiLastReactedAirTechAt = 0;
    const isFinal = this.p1Wins === this.targetWins - 1 && this.p2Wins === this.targetWins - 1 && this.targetWins > 1;
    this.roundCutin = { text: isFinal ? 'FINAL ROUND' : `ROUND ${this.currentRound}`, born: now, dur: 940 };
    this.roundPauseUntil = now + 960;
    playSE('gong_start', 0.88);
    this.notifySpUI();
  }

  unlockAfterGo() {
    const now = performance.now();
    this.readyLocked = false;
    this.lastFrameAt = now;
    this.physicsAccum = 0;
    this.roundCutin = null;
    this.roundPauseUntil = 0;
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    // ラウンド開始前からガードを押しっぱなし／直前先行タップしていた場合、解禁0フレーム目で即ガード発動！
    this.flushPreBufferedGuards(now);
    this.callbacks.onTurn?.('弱 ＞ 強 ＞ ガード ＞ 弱（長押し離しで跳びアッパー＆投げ）！体力0でK.O.決着！');
    this.notifySpUI(now);
  }

  shiftTimersAfterSpFreeze(freezeMs) {
    if (!(freezeMs > 0)) return;
    for (const k of ['aiNextThinkAt', 'aiLastReactedFoeActAt', 'aiLastReactedAirTechAt']) {
      if (typeof this[k] === 'number' && this[k] > 0) this[k] += freezeMs;
    }
    this.cpuRecentFoeThrows = (this.cpuRecentFoeThrows || []).map((ts) => ts + freezeMs);
    this.cpuRecentFoeStrongs = (this.cpuRecentFoeStrongs || []).map((it) => ({ ...it, at: it.at + freezeMs }));
    for (const f of [this.p1, this.p2]) {
      if (!f) continue;
      for (const k of ['armorUntil', 'hurtUntil', 'stunUntil', 'cooldownUntil', 'lastHitAt', 'hpPopAt', 'guardReleasedAt', 'guardCrackedAt', 'guardResetAt', 'airKickReadyUntil', 'upperJuggledUntil', 'airComboInvulnUntil', 'airTechWindowUntil', 'airTechArmedAt', 'guardBreakStunUntil', 'upperLandingPunishUntil', 'spBlockedPunishUntil', 'punchComboUntil']) {
        if (f[k] > 0) f[k] += freezeMs;
      }
      if (f.action?.startAt) f.action.startAt += freezeMs;
      if (f.chargingMove?.startAt) f.chargingMove.startAt += freezeMs;
      if (f.bufferedInput?.expiresAt) f.bufferedInput.expiresAt += freezeMs;
    }
  }

  updateSpCutin(now) {
    const ci = this.spCutin;
    if (!ci) return;

    // 1人プレイCPU戦：プレイヤーSP暗転中にCPUが難易度に応じた確率で暗転返し／ガード読み合いを行う
    if (!this.isOnline && !this.isLocal2P && ci.actorKey === 'p1' && !ci.counterSp && !ci.cpuReacted && now - ci.startAt >= 185) {
      ci.cpuReacted = true;
      const cpu = this.p2;
      const prof = this.getCpuProfile();
      if (cpu.hp > 0 && now >= (cpu.stunUntil || 0)) {
        if ((cpu.spGauge || 0) >= 100 && Math.random() < prof.spCutinCounterRate) {
          this.triggerAction('p2', 'sp', now);
          return;
        }
        if (cpu.grounded && !cpu.action && Math.random() < prof.spCutinGuardRate) {
          this.triggerAction('p2', 'guard', now, { hold: false });
        }
      }
    }

    if (now - ci.startAt >= ci.dur) {
      const freezeMs = Math.max(0, now - ci.startAt);
      const actor = ci.actor;
      const counter = ci.counterSp;
      const isCriticalSp = Boolean(ci.isCritical);
      this.spCutin = null;
      // 案A：暗転中は相手の技タイマーを完全停止させていたので、暗転時間ぶん正確に加算！
      this.shiftTimersAfterSpFreeze(freezeMs);

      if (counter?.actor) {
        this.executeSpClash(actor, counter.actor, now);
        this.notifySpUI(now);
        return;
      }

      const timings = this.getActionTimings(actor, 'sp');
      actor.action = {
        kind: 'sp',
        startAt: now,
        ...timings,
        isCriticalSp,
        hitResolved: false,
        counterTriggered: false
      };

      // 暗転中に相手が先行ガード入力していた場合、暗転明け1フレーム目で即座にガードを張る！
      const foe = actor === this.p1 ? this.p2 : this.p1;
      if (foe?.bufferedInput?.kind === 'guard' && now <= foe.bufferedInput.expiresAt && this.canStartAction(foe, now, 'guard')) {
        const bi = foe.bufferedInput;
        foe.bufferedInput = null;
        this.triggerAction(foe.owner, 'guard', now, bi.opts);
      }

      playComicFoley('sp_launch', 1.0);
      this.notifySpUI(now);
    }
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    const now = performance.now();
    if (next) {
      this.paused = true;
      this.pausedAt = now;
      this.timers.pause(now);
      return;
    }
    const delta = Math.max(0, now - (this.pausedAt || now));
    this.paused = false;
    this.lastFrameAt = now;
    this.physicsAccum = 0;
    const shiftVal = (key) => {
      if (typeof this[key] === 'number' && this[key] > 0) this[key] += delta;
    };
    shiftVal('roundPauseUntil');
    shiftVal('hitStopUntil');
    shiftVal('aiNextThinkAt');
    shiftVal('aiLastReactedFoeActAt');
    shiftVal('aiLastReactedAirTechAt');
    this.cpuRecentFoeThrows = (this.cpuRecentFoeThrows || []).map((ts) => ts + delta);
    this.cpuRecentFoeStrongs = (this.cpuRecentFoeStrongs || []).map((it) => ({ ...it, at: it.at + delta }));
    if (this.roundCutin?.born) this.roundCutin.born += delta;
    if (this.spCutin) {
      if (this.spCutin.startAt) this.spCutin.startAt += delta;
      if (this.spCutin.counterSp?.triggeredAt) this.spCutin.counterSp.triggeredAt += delta;
    }
    if (this.koBanner?.born) this.koBanner.born += delta;
    if (this.koSequence) {
      if (this.koSequence.startAt) this.koSequence.startAt += delta;
      if (this.koSequence.lastTrailAt) this.koSequence.lastTrailAt += delta;
    }
    if (this.finishZoom?.startAt) this.finishZoom.startAt += delta;
    if (this.activeThrow) {
      if (this.activeThrow.startAt) this.activeThrow.startAt += delta;
      if (this.activeThrow.lastTickAt) this.activeThrow.lastTickAt += delta;
    }
    if (this.activeRush) {
      if (this.activeRush.startAt) this.activeRush.startAt += delta;
      if (this.activeRush.nextHitAt) this.activeRush.nextHitAt += delta;
    }
    for (const f of [this.p1, this.p2]) {
      if (!f) continue;
      for (const k of ['armorUntil', 'hurtUntil', 'stunUntil', 'cooldownUntil', 'lastHitAt', 'hpPopAt', 'guardReleasedAt', 'guardCrackedAt', 'guardResetAt', 'airKickReadyUntil', 'upperJuggledUntil', 'airComboInvulnUntil', 'airTechWindowUntil', 'airTechArmedAt', 'guardBreakStunUntil', 'upperLandingPunishUntil', 'spBlockedPunishUntil', 'punchComboUntil']) {
        if (f[k] > 0) f[k] += delta;
      }
      if (f.action?.startAt) f.action.startAt += delta;
      if (f.chargingMove?.startAt) f.chargingMove.startAt += delta;
      if (f.bufferedInput?.expiresAt) f.bufferedInput.expiresAt += delta;
    }
    for (const key of ['p1', 'p2']) {
      if (this.comboBanner?.[key]?.born) this.comboBanner[key].born += delta;
    }
    for (const arr of [this.popups, this.flashes, this.shockRings, this.particles, this.trails, this.balloons, this.emoteBubbles, this.wallImpacts, this.shards]) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (item && typeof item.born === 'number' && item.born > 0) item.born += delta;
      }
    }
    this.timers.resume(now);
  }

  start() {
    this.running = true;
    this.lastFrameAt = performance.now();
    const step = () => {
      if (!this.running) return;
      if (this.paused) {
        this.lastFrameAt = performance.now();
        requestAnimationFrame(step);
        return;
      }
      const now = performance.now();
      const dt = Math.min(48, Math.max(0, now - this.lastFrameAt));
      this.lastFrameAt = now;

      if (this.spCutin) {
        this.updateSpCutin(now);
        this.render(now);
        requestAnimationFrame(step);
        return;
      }

      if (this.finishZoom && now - this.finishZoom.startAt >= this.finishZoom.dur) {
        this.finishZoom = null;
      }

      // KOスロー＆遅延HP0減少は決着後・ヒットストップ中も止めず確実に進行！
      this.stepDisplayHpAndKo(now, dt);

      if (!this.readyLocked && !this.finished && now >= this.hitStopUntil) {
        if (now >= this.roundPauseUntil) {
          this.slowMoActive = false;
          this.physicsAccum += dt;
          let sub = 0;
          while (this.physicsAccum >= FIXED_DT && sub < 3) {
            this.flushPreBufferedGuards(now);
            this.updateCpuAI(now);
            this.stepPhysics(now);
            this.physicsAccum -= FIXED_DT;
            sub++;
            if (this.finished || this.spCutin || now < this.roundPauseUntil || now < this.hitStopUntil) {
              if (now < this.hitStopUntil) this.physicsAccum = 0;
              break;
            }
          }
        }
        this.notifySpUI(now);
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  getMatchResultSummary() {
    const c1 = this.statsCounters.p1;
    const c2 = this.statsCounters.p2;
    const topName = c1.hits >= c2.hits ? this.p1Name : this.p2Name;
    const topCounters = Math.max(c1.counters, c2.counters);
    const funnyAward = topCounters >= 2
      ? `鉄壁ジャストカウンター王：${c1.counters >= c2.counters ? this.p1Name : this.p2Name}（カウンター ${topCounters}回）`
      : `ぼこすかタイマン王：${topName}（直撃 ${Math.max(c1.hits, c2.hits)}発）`;
    const myC = this.myKey === 'p2' ? c2 : c1;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      turnMode: 'turn',
      funnyAward,
      myHits: myC.hits || 0,
      myCounters: myC.counters || 0,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter,
      p1AvatarImg: this.p1AvatarImg,
      p2AvatarImg: this.p2AvatarImg
    };
  }

  computeViewLayout() {
    const cssW = Math.max(320, Math.round(this.canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 844) || 844));
    const cssH = Math.max(240, Math.round(this.canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 390) || 390));
    const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const isCompact = cssH < 480 || cssW < 900;
    const hudTopY = isCompact ? 8 : 12;
    const hudCardH = isCompact ? 58 : 74;
    const hudSafeBottomPx = hudTopY + hudCardH + 8;

    // v12.26 案1：設定ボタン（⚙）を中央 ROUND クレスト真下へ移設したため、左右とも完全対称パディングで体力HUDを画面ド真ん中へ最大化！
    const sideEdgePad = isCompact ? 12 : Math.max(24, Math.floor(cssW * 0.03));
    const rightSafePad = sideEdgePad;
    const toolsLeftPx = cssW - rightSafePad;
    try {
      if (typeof document !== 'undefined' && document.body?.style) {
        const hudBottomVal = `${hudTopY + hudCardH}px`;
        if (this._lastHudBottomCss !== hudBottomVal) {
          this._lastHudBottomCss = hudBottomVal;
          document.body.style.setProperty('--rag-hud-bottom', hudBottomVal);
        }
      }
    } catch (_) {}

    // 鉄拳8風フルワイドフレーミング：キャラが大きく見切れゼロで全面に映る比率！
    const scale = Math.min(cssW / WORLD_W, cssH / WORLD_H);
    const originX = (cssW - WORLD_W * scale) * 0.5;
    const originY = (cssH - WORLD_H * scale) * 0.5;
    return {
      cssW,
      cssH,
      dpr,
      isCompact,
      hudTopY,
      hudCardH,
      hudSafeBottomPx,
      rightSafePad,
      toolsLeftPx,
      scale,
      originX,
      originY
    };
  }

  computeHudLayout(view) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const edgePad = isCompact ? 12 : Math.max(24, Math.floor(cssW * 0.03));
    const centerBadgeW = isCompact ? 96 : 126;
    const centerGap = isCompact ? 6 : 10;

    // 案1：設定ボタンがROUND真下にあるため、PC・スマホ横・GPすべてで100%完全中央対称（centerX = cssW/2）＆最大幅！
    const centerX = cssW * 0.5;
    const maxAvailSide = Math.floor(cssW * 0.5 - centerBadgeW * 0.5 - edgePad - centerGap);
    const sideW = Math.max(130, Math.min(410, maxAvailSide));
    const leftX = Math.floor(centerX - centerBadgeW * 0.5 - centerGap - sideW);
    const rightX = Math.floor(centerX + centerBadgeW * 0.5 + centerGap);
    return {
      centerX,
      centerBadgeW,
      centerGap,
      leftX,
      rightX,
      sideW,
      hudTopY,
      hudCardH,
      rightSafePad: edgePad
    };
  }

  getRedTintedShieldCanvas(shieldImg) {
    if (this._redShieldCanvas) return this._redShieldCanvas;
    if (!shieldImg || !shieldImg.complete || !shieldImg.naturalWidth) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      if (!g) return null;
      g.drawImage(shieldImg, 0, 0, 256, 256);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(255, 24, 58, 0.88)';
      g.fillRect(0, 0, 256, 256);
      this._redShieldCanvas = c;
      return c;
    } catch (_) {
      return null;
    }
  }

  drawFighter(ctx, f, now, usePixi = false) {
    const act = f.action;
    const ph = this.getActionPhase(f, now);
    const isHurt = now < f.hurtUntil || f.hp <= 0;

    let pose = 'idle';
    if (isHurt) {
      pose = 'hurt';
    } else if (f.chargingMove) {
      pose = f.chargingMove.kind === 'throw' ? 'charge_throw' : 'charge_upper';
    } else if (act) {
      if (ph.phase === 'startup') {
        if (act.kind === 'punch') pose = 'windup_punch';
        else if (act.kind === 'upper') pose = 'windup_upper';
        else if (act.kind === 'kick') pose = 'windup_kick';
        else if (act.kind === 'throw') pose = 'windup_throw';
        else if (act.kind === 'sp') pose = 'sp_windup';
        else pose = act.kind;
      } else if (ph.phase === 'active') {
        pose = act.kind;
      } else {
        pose = 'idle';
      }
    }

    // 接地シャドウ（3Dトイアリーナ床に自然に溶け込む完全ソフトフェード楕円シャドウ！）
    const hAboveFloor = Math.max(0, (FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45) - f.y);
    const shScale = Math.max(0.42, 1 - hAboveFloor / 260);
    ctx.save();
    if (!this._legacyRagdollRender) {
      const shR = 86 * shScale;
      ctx.translate(f.x, FLOOR_Y - 2);
      ctx.scale(1, 0.22);
      const shGrad = ctx.createRadialGradient(0, 0, shR * 0.08, 0, 0, shR);
      shGrad.addColorStop(0, this.stageMode === 'ice' ? 'rgba(12, 48, 96, 0.34)' : 'rgba(28, 16, 48, 0.38)');
      shGrad.addColorStop(0.58, this.stageMode === 'ice' ? 'rgba(12, 48, 96, 0.14)' : 'rgba(28, 16, 48, 0.16)');
      shGrad.addColorStop(1, 'rgba(28, 16, 48, 0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.arc(0, 0, shR, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(20, 11, 46, 0.34)';
      ctx.beginPath();
      ctx.ellipse(f.x, FLOOR_Y - 2, 74 * shScale, 15 * shScale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(f.x, f.y);

    // 3すくみ予備動作テレグラフ（PixiJS有効時は縁なしソフトGPU発光へ委譲！）
    if (!usePixi && act && ph.phase === 'startup' && (act.kind === 'kick' || act.kind === 'throw' || act.kind === 'punch' || act.kind === 'upper')) {
      const isStrong = act.kind === 'kick' || act.kind === 'throw';
      const isUpperMove = act.kind === 'upper';
      const isThrowMove = act.kind === 'throw';
      const pop = Math.min(1, ph.progress * 1.65);
      const pulse = 0.88 + 0.14 * Math.sin(ph.progress * Math.PI * 5);

      ctx.save();
      ctx.scale(f.facing, 1);
      const cx = isStrong ? 12 : (isUpperMove ? 26 : 44);
      const cy = isUpperMove ? 8 - ph.progress * 26 : -14;
      const spikes = isStrong ? 14 : 10;
      const outerR = (isStrong ? 116 : 68) * (0.72 + pop * 0.36) * pulse;
      const innerR = outerR * (isStrong ? 0.50 : 0.44);
      const rot = ph.progress * (isStrong ? 0.85 : 0.45);

      // 爆裂コミック・スターバースト本体（黒縁＋鮮烈グラデ＋ハーフトーン粒感）
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      const grad = ctx.createRadialGradient(0, 0, innerR * 0.15, 0, 0, outerR);
      if (isStrong) {
        grad.addColorStop(0, '#fff9c4');
        grad.addColorStop(0.45, isThrowMove ? '#ff9f1c' : '#ff6a00');
        grad.addColorStop(1, isThrowMove ? '#9333ea' : '#ff2442');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.42, '#ffb3d1');
        grad.addColorStop(1, '#ff2d78');
      }
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i * Math.PI) / spikes;
        const r = i % 2 === 0 ? outerR * (i % 4 === 0 ? 1.08 : 0.90) : innerR;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isStrong ? 5.2 : 4.2;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 内側の白熱コアスター（コミックの抜け感）
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = (i * Math.PI) / spikes + 0.12;
        const r = (i % 2 === 0 ? outerR * 0.52 : innerR * 0.48);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = isStrong ? 'rgba(255, 245, 157, 0.88)' : 'rgba(255, 255, 255, 0.88)';
      ctx.fill();

      // 周囲に弾けるコミック4芒星スパーク（4個）
      const sparkCol = isStrong ? '#ffe047' : '#ff85b3';
      for (let s = 0; s < 4; s++) {
        const sa = s * (Math.PI / 2) + 0.45 - rot * 0.5;
        const sr = outerR * 1.12;
        const sx = Math.cos(sa) * sr;
        const sy = Math.sin(sa) * sr;
        const ss = isStrong ? 12 : 8.5;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = sparkCol;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -ss); ctx.lineTo(ss * 0.32, -ss * 0.32);
        ctx.lineTo(ss, 0); ctx.lineTo(ss * 0.32, ss * 0.32);
        ctx.lineTo(0, ss); ctx.lineTo(-ss * 0.32, ss * 0.32);
        ctx.lineTo(-ss, 0); ctx.lineTo(-ss * 0.32, -ss * 0.32);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      ctx.restore();
    }

    // ピンチ逆転オーラ（PixiJS有効時はGPUオーラへ委譲）
    if (!usePixi && this.isInRage(f)) {
      const pulse = 1 + 0.08 * Math.sin(now * 0.022);
      ctx.save();
      const rg = ctx.createRadialGradient(0, -10, 24, 0, -10, FIGHTER_DRAW_SIZE * 0.56 * pulse);
      rg.addColorStop(0, 'rgba(255, 62, 24, 0.34)');
      rg.addColorStop(0.55, 'rgba(255, 138, 0, 0.22)');
      rg.addColorStop(1, 'rgba(255, 30, 66, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, -10, FIGHTER_DRAW_SIZE * 0.56 * pulse, 0, Math.PI * 2);
      ctx.fill();
      // 立ち昇る逆転の熱気ライン
      ctx.strokeStyle = 'rgba(255, 196, 46, 0.72)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const phase = ((now * 0.0028 + i * 0.25) % 1);
        const rx = Math.sin(i * 2.1 + now * 0.004) * 64;
        const ry = 88 - phase * 185;
        ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.85;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx, ry - 22);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 長押しタメ中オーラ（PixiJS有効時はGPUソフトリングへ委譲）
    if (!usePixi && f.chargingMove && !isHurt) {
      const isUpCharge = f.chargingMove.kind === 'upper';
      const pulse = 1 + 0.08 * Math.sin(now * 0.028);
      ctx.save();
      ctx.strokeStyle = isUpCharge ? '#ffe047' : '#ff9f1c';
      ctx.fillStyle = isUpCharge ? 'rgba(255, 224, 71, 0.18)' : 'rgba(255, 159, 28, 0.20)';
      ctx.lineWidth = 6.5;
      ctx.setLineDash([14, 8]);
      ctx.beginPath();
      ctx.arc(0, -10, FIGHTER_DRAW_SIZE * 0.44 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      // 集中スパーク
      ctx.strokeStyle = isUpCharge ? '#ff2d78' : '#c084fc';
      ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + now * 0.008;
        const r1 = FIGHTER_DRAW_SIZE * 0.34;
        const r2 = FIGHTER_DRAW_SIZE * 0.50 * pulse;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r1, -10 + Math.sin(a) * r1);
        ctx.lineTo(Math.cos(a) * r2, -10 + Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // WEIGHT 必殺後 防御アップ（PixiJS有効時は縁なしGPUハニカムドーム＆結晶へ委譲）
    if (!usePixi && now < (f.armorUntil || 0)) {
      const pulse = 1 + 0.035 * Math.sin(now * 0.014);
      const domeR = FIGHTER_DRAW_SIZE * 0.50 * pulse;
      const domeCy = -6;
      const footDy = Math.max(46, (FLOOR_Y - 6) - f.y);

      ctx.save();
      // 1) 足元の黄金衝撃リング＆放射トゲ（鉄壁の踏ん張り表現）
      ctx.save();
      ctx.translate(0, footDy);
      const floorRingGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, domeR * 1.15);
      floorRingGrad.addColorStop(0, 'rgba(255, 224, 71, 0.34)');
      floorRingGrad.addColorStop(0.65, 'rgba(74, 222, 128, 0.24)');
      floorRingGrad.addColorStop(1, 'rgba(255, 224, 71, 0)');
      ctx.fillStyle = floorRingGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, domeR * 1.15, domeR * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, domeR * 0.92, domeR * 0.21, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, domeR * 0.72, domeR * 0.15, 0, 0, Math.PI * 2);
      ctx.stroke();
      // 足元から放射する黄金スパイク
      ctx.fillStyle = '#ffe047';
      for (let k = 0; k < 8; k++) {
        const ka = (k * Math.PI * 2) / 8 + now * 0.0014;
        const rx = Math.cos(ka) * domeR * 0.96;
        const ry = Math.sin(ka) * domeR * 0.22;
        const ox = Math.cos(ka) * domeR * 1.16;
        const oy = Math.sin(ka) * domeR * 0.27;
        ctx.beginPath();
        ctx.moveTo(rx - Math.sin(ka) * 5, ry + Math.cos(ka) * 2);
        ctx.lineTo(ox, oy);
        ctx.lineTo(rx + Math.sin(ka) * 5, ry - Math.cos(ka) * 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 2) 半透明エメラルド×ゴールドの六角ハニカム結晶ドーム本体
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, domeCy, domeR, 0, Math.PI * 2);
      ctx.clip();

      const domeGrad = ctx.createRadialGradient(-domeR * 0.25, domeCy - domeR * 0.3, domeR * 0.12, 0, domeCy, domeR);
      domeGrad.addColorStop(0, 'rgba(255, 250, 200, 0.08)');
      domeGrad.addColorStop(0.58, 'rgba(74, 222, 128, 0.14)');
      domeGrad.addColorStop(0.86, 'rgba(250, 204, 21, 0.34)');
      domeGrad.addColorStop(1, 'rgba(255, 240, 120, 0.62)');
      ctx.fillStyle = domeGrad;
      ctx.fillRect(-domeR, domeCy - domeR, domeR * 2, domeR * 2);

      // ハニカム六角格子（球面縁に近いセルほど鮮やかに光る！）
      const hexR = 23;
      const hexW = hexR * 1.5;
      const hexH = hexR * Math.sqrt(3);
      const driftY = (now * 0.015) % hexH;
      ctx.lineWidth = 2.0;
      for (let col = -6; col <= 6; col++) {
        for (let row = -6; row <= 6; row++) {
          const hx = col * hexW;
          const hy = domeCy + row * hexH + (col % 2 !== 0 ? hexH * 0.5 : 0) - driftY;
          const distRatio = Math.hypot(hx, hy - domeCy) / domeR;
          if (distRatio > 1.15) continue;
          const cellAlpha = 0.16 + Math.min(0.65, distRatio * distRatio * 0.72);
          ctx.beginPath();
          for (let v = 0; v < 6; v++) {
            const va = (v * Math.PI) / 3;
            const vx = hx + Math.cos(va) * (hexR - 1.5);
            const vy = hy + Math.sin(va) * (hexR - 1.5);
            if (v === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          if (distRatio > 0.62 && ((col + row) & 1) === 0) {
            ctx.fillStyle = `rgba(255, 224, 71, ${cellAlpha * 0.24})`;
            ctx.fill();
          }
          ctx.strokeStyle = distRatio > 0.68
            ? `rgba(255, 234, 112, ${cellAlpha})`
            : `rgba(74, 222, 128, ${cellAlpha * 0.85})`;
          ctx.stroke();
        }
      }
      ctx.restore();

      // 3) 黄金外周リム＆左上ガラス光沢アーク
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.arc(0, domeCy, domeR, 0, Math.PI * 2);
      ctx.stroke();

      const rimGrad = ctx.createLinearGradient(-domeR, domeCy - domeR, domeR, domeCy + domeR);
      rimGrad.addColorStop(0, '#fff9c4');
      rimGrad.addColorStop(0.5, '#4ade80');
      rimGrad.addColorStop(1, '#facc15');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.arc(0, domeCy, domeR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, domeCy, domeR - 7, -Math.PI * 0.82, -Math.PI * 0.42);
      ctx.stroke();

      // 4) 周囲をゆっくり浮遊するエメラルド×ゴールド結晶破片（4個）
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + now * 0.0018 + 0.4;
        const r = domeR + 12 + Math.sin(now * 0.006 + i * 2) * 5;
        const sx = Math.cos(a) * r;
        const sy = domeCy + Math.sin(a) * r * 0.86;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a + Math.PI / 4);
        ctx.fillStyle = i % 2 === 0 ? '#4ade80' : '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(0, -11); ctx.lineTo(7, 0); ctx.lineTo(0, 11); ctx.lineTo(-7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.moveTo(0, -8); ctx.lineTo(3.5, -1); ctx.lineTo(0, 2); ctx.lineTo(-3.5, -1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // 案A：SP完全無敵中の白金フラッシュ光輪（PixiJS有効時はGPU光輪へ委譲）
    if (!usePixi && this.isSpInvulnerable(f, now)) {
      const pulse = 1 + 0.06 * Math.sin(now * 0.036);
      ctx.save();
      ctx.strokeStyle = '#ffe047';
      ctx.fillStyle = 'rgba(255, 248, 196, 0.22)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, -10, FIGHTER_DRAW_SIZE * 0.49 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, -10, FIGHTER_DRAW_SIZE * 0.54 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // ビッグキャラ本体（カスタム技ポーズ写真 ＞ MediaPipe骨格自動変形 ＞ フォールバック）
    // v12.27 極濃3層リムライト発光（オフスクリーン実ポーズシルエット抽出により、昼の明るい背景でも視認性3倍！）
    //   ・強攻撃（キック／投げ）：極濃オレンジ＋黄金エッジ全身リム（＋PixiJS側で黄金十字キラッ！複合）
    //   ・弱攻撃（パンチ／アッパー）：極濃ホットピンク＋ブライトローズ全身リムのみ（十字キラッ無しで一目判別！）
    const isDizzyStun = f.hp > 0 && now < (f.guardBreakStunUntil || 0);
    ctx.save();
    ctx.rotate(isDizzyStun ? Math.sin(now * 0.015) * 0.16 : f.angle);
    const drawOpts = {
      drawSize: FIGHTER_DRAW_SIZE,
      facing: f.facing,
      pose,
      poseProgress: ph.progress,
      isHurt,
      timeSec: now * 0.001
    };
    const showStartupRim = Boolean(
      !this._legacyRagdollRender &&
      act &&
      ph.phase === 'startup' &&
      (act.kind === 'kick' || act.kind === 'throw' || act.kind === 'punch' || act.kind === 'upper')
    );
    if (showStartupRim) {
      const isStrongRim = act.kind === 'kick' || act.kind === 'throw';
      const rimPulse = 0.84 + 0.22 * Math.sin(ph.progress * Math.PI);
      const outerCol = isStrongRim ? '#ff5500' : '#ff0078';
      const innerCol = isStrongRim ? '#ffe047' : '#ff8cd8';
      const bloomCol = isStrongRim ? 'rgba(255, 118, 0, 0.98)' : 'rgba(255, 16, 138, 0.98)';

      if (typeof document !== 'undefined') {
        if (!this._rimCanvas) {
          this._rimCanvas = document.createElement('canvas');
          this._rimCanvas.width = 380;
          this._rimCanvas.height = 380;
          this._rimCtx = this._rimCanvas.getContext('2d');
        }
        const rCtx = this._rimCtx;
        if (rCtx) {
          const half = 190;
          // 1) 実ポーズのシルエットを単色抽出（手足の骨格変形にも100%完全追従！）
          rCtx.setTransform(1, 0, 0, 1, 0, 0);
          rCtx.globalCompositeOperation = 'source-over';
          rCtx.clearRect(0, 0, 380, 380);
          rCtx.save();
          rCtx.translate(half, half);
          drawHybridActionFighter(rCtx, f.fighter, drawOpts);
          rCtx.globalCompositeOperation = 'source-in';
          rCtx.fillStyle = outerCol;
          rCtx.fillRect(-half, -half, 380, 380);
          rCtx.restore();

          // 2) 外側：極濃ネオンブルーム＋8方向ソリッド太輪郭（昼の明るい背景でも白飛び・薄れゼロ！）
          ctx.save();
          ctx.shadowColor = bloomCol;
          ctx.shadowBlur = (isStrongRim ? 26 : 24) * rimPulse;
          const rOut = (isStrongRim ? 8.5 : 8.0) * rimPulse;
          ctx.globalAlpha = 0.92;
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            ctx.drawImage(this._rimCanvas, -half + Math.cos(a) * rOut, -half + Math.sin(a) * rOut);
          }
          ctx.restore();

          // 3) 内側：鮮烈ハイライトエッジ（キャラ境界にピシッと光る高輝度ライン）
          rCtx.save();
          rCtx.globalCompositeOperation = 'source-in';
          rCtx.fillStyle = innerCol;
          rCtx.fillRect(0, 0, 380, 380);
          rCtx.restore();
          ctx.save();
          ctx.globalAlpha = 0.88;
          const rIn = 3.8 * rimPulse;
          for (let k = 0; k < 4; k++) {
            const a = (k * Math.PI) / 2 + Math.PI / 4;
            ctx.drawImage(this._rimCanvas, -half + Math.cos(a) * rIn, -half + Math.sin(a) * rIn);
          }
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.shadowColor = bloomCol;
        ctx.shadowBlur = 24 * rimPulse;
        drawHybridActionFighter(ctx, f.fighter, drawOpts);
        ctx.restore();
      }
      // 4) 本体写真をくっきり最前面に重ねて顔・服装の鮮明さを100%保持！
      if (now < (f.airComboInvulnUntil || 0)) {
        ctx.globalAlpha = 0.72 + 0.24 * Math.sin(now * 0.045);
      }
      drawHybridActionFighter(ctx, f.fighter, drawOpts);
    } else {
      if (now < (f.airComboInvulnUntil || 0)) {
        ctx.globalAlpha = 0.72 + 0.24 * Math.sin(now * 0.045);
      }
      drawHybridActionFighter(ctx, f.fighter, drawOpts);
    }
    ctx.restore();

    // v13.8 ガードブレイク2.5秒ピヨリスタン演出：頭上を3つの黄金ピヨピヨ星がグルグル周回！
    if (isDizzyStun) {
      const headY = -FIGHTER_DRAW_SIZE * 0.48;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      for (let i = 0; i < 3; i++) {
        const a = now * 0.0085 + (i * Math.PI * 2) / 3;
        const sx = Math.cos(a) * 44;
        const sy = headY + Math.sin(a) * 12;
        const sr = 9.5 + Math.sin(a) * 2.5;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(now * 0.012 + i);
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? sr : sr * 0.44;
          const pa = (k * Math.PI) / 5 - Math.PI / 2;
          if (k === 0) ctx.moveTo(Math.cos(pa) * r, Math.sin(pa) * r);
          else ctx.lineTo(Math.cos(pa) * r, Math.sin(pa) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 攻撃エフェクト＆ガードシールド（PixiJS有効時は縁なし60fps GPUスプライトへ完全委譲！）
    if (!usePixi && act && ph.phase === 'active') {
      ctx.save();
      ctx.scale(f.facing, 1);
      if (act.kind === 'punch') {
        // ④ ソニックパンチ＆ソニックリング（案1：極太ピンク集中レーザー槍＋黒縁二重ショックウェーブリング＋稲妻スパーク！）
        const p = Math.sin(ph.progress * Math.PI);
        const stepBoost = (act.comboStep || 0) * 20;
        const tipX = 112 + p * 124 + stepBoost;
        const tailX = 18;
        const cy = -18;
        const halfW = (20 + (act.comboStep || 0) * 5) * Math.max(0.45, p);

        // 奥側ソニックリング（小・斜め3D楕円）
        const drawComicRing = (rx, ry, radX, radY, lw) => {
          ctx.save();
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = lw + 5;
          ctx.beginPath();
          ctx.ellipse(rx, ry, radX, radY, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ff6aa2';
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.ellipse(rx, ry, radX, radY, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(2, lw * 0.36);
          ctx.beginPath();
          ctx.ellipse(rx, ry, radX, radY, 0, -Math.PI * 0.72, -Math.PI * 0.12);
          ctx.stroke();
          ctx.restore();
        };
        drawComicRing(tailX + (tipX - tailX) * 0.24, cy, 11, 28 * Math.max(0.55, p), 5);
        drawComicRing(tailX + (tipX - tailX) * 0.44, cy, 15, 44 * Math.max(0.55, p), 6.5);

        // 鋭利なピンク・ソニックレーザー槍本体（黒縁付き）
        const beamGrad = ctx.createLinearGradient(tailX, cy, tipX, cy);
        beamGrad.addColorStop(0, 'rgba(255, 45, 120, 0.35)');
        beamGrad.addColorStop(0.55, '#ff2d78');
        beamGrad.addColorStop(0.88, '#ff9ec4');
        beamGrad.addColorStop(1, '#ffffff');
        ctx.beginPath();
        ctx.moveTo(tailX, cy - 4);
        ctx.lineTo(tipX - 42, cy - halfW * 0.55);
        ctx.lineTo(tipX - 50, cy - halfW * 1.12);
        ctx.lineTo(tipX, cy);
        ctx.lineTo(tipX - 50, cy + halfW * 1.12);
        ctx.lineTo(tipX - 42, cy + halfW * 0.55);
        ctx.lineTo(tailX, cy + 4);
        ctx.closePath();
        ctx.fillStyle = beamGrad;
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // 中央の白熱スピードコアライン
        ctx.beginPath();
        ctx.moveTo(tailX + 12, cy);
        ctx.lineTo(tipX - 18, cy - halfW * 0.28);
        ctx.lineTo(tipX - 4, cy);
        ctx.lineTo(tipX - 18, cy + halfW * 0.28);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        // リング周囲にパチッと走るコミック稲妻スパーク
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const sparkX = tailX + (tipX - tailX) * 0.56;
        for (const sgn of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sparkX - 12, cy + sgn * 34);
          ctx.lineTo(sparkX + 2, cy + sgn * 48);
          ctx.lineTo(sparkX + 16, cy + sgn * 36);
          ctx.stroke();
          ctx.strokeStyle = '#ffe047';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4.2;
        }
      } else if (act.kind === 'upper') {
        // 弱長押しアッパー：コミック黒縁付きの昇龍クレセント・アッパー斬撃！
        const p = Math.sin(ph.progress * Math.PI);
        const rOut = 108 + p * 34;
        const rIn = rOut - (34 * Math.max(0.45, p));
        const aStart = 0.42;
        const aEnd = -1.68;
        ctx.beginPath();
        ctx.arc(44, -24, rOut, aStart, aEnd, true);
        ctx.arc(38, -20, rIn, aEnd, aStart, false);
        ctx.closePath();
        const uGrad = ctx.createLinearGradient(44, 60, 44, -145);
        uGrad.addColorStop(0, '#ff2d78');
        uGrad.addColorStop(0.65, '#ff85b3');
        uGrad.addColorStop(1, '#fff59d');
        ctx.fillStyle = uGrad;
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.8;
        ctx.lineJoin = 'round';
        ctx.stroke();
      } else if (act.kind === 'throw') {
        // ③ ダブル掴みクロー（案1：オレンジ×パープルがX字に交差する極太3連獣爪スラッシュ＋交点コミック火花！）
        const p = Math.sin(ph.progress * Math.PI);
        const cx = 104;
        const cy = -14;
        const clawScale = 0.72 + p * 0.46;

        const drawClawSet = (flipX, mainCol, midCol, tipCol) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(flipX * clawScale, clawScale);
          const offsets = [
            { ox: -16, oy: -20, len: 108, w: 13 },
            { ox: 0, oy: 0, len: 122, w: 16 },
            { ox: 16, oy: 20, len: 108, w: 13 }
          ];
          for (const cl of offsets) {
            ctx.save();
            ctx.translate(cl.ox, cl.oy);
            ctx.rotate(-0.74);
            const cGrad = ctx.createLinearGradient(-cl.len * 0.55, 0, cl.len * 0.55, 0);
            cGrad.addColorStop(0, mainCol);
            cGrad.addColorStop(0.6, midCol);
            cGrad.addColorStop(1, tipCol);
            ctx.beginPath();
            ctx.moveTo(-cl.len * 0.54, 0);
            ctx.quadraticCurveTo(0, -cl.w * 1.15, cl.len * 0.56, -cl.w * 0.12);
            ctx.quadraticCurveTo(0, cl.w * 0.35, -cl.len * 0.54, 0);
            ctx.closePath();
            ctx.fillStyle = cGrad;
            ctx.fill();
            ctx.strokeStyle = '#1c103b';
            ctx.lineWidth = 4.2;
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.restore();
          }
          ctx.restore();
        };

        // オレンジ3連爪 ＆ パープル3連爪が豪快にX交差！
        drawClawSet(1, '#ff5500', '#ff9f1c', '#fff59d');
        drawClawSet(-1, '#7c3aed', '#c084fc', '#f5d0fe');

        // 交差ポイントのコミック小爆発スパーク（上下左右）
        for (const [sx, sy, col] of [[cx, cy - 52, '#ffe047'], [cx, cy + 52, '#ff9f1c'], [cx - 52, cy, '#ffe047'], [cx + 52, cy, '#e879f9']]) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.fillStyle = col;
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const ka = (k * Math.PI) / 4;
            const kr = k % 2 === 0 ? 14 * Math.max(0.5, p) : 5;
            if (k === 0) ctx.moveTo(Math.cos(ka) * kr, Math.sin(ka) * kr);
            else ctx.lineTo(Math.cos(ka) * kr, Math.sin(ka) * kr);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else if (act.kind === 'sp') {
        const p = Math.sin(ph.progress * Math.PI);
        const spCol = f.typeProfile?.color || '#ff2d55';
        const reach = 96 + p * 180;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 34 * Math.max(0.4, p);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(reach * 0.65, -18, 118 + p * 34, -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = spCol;
        ctx.lineWidth = 24 * Math.max(0.35, p);
        ctx.beginPath();
        ctx.arc(reach * 0.65, -18, 118 + p * 34, -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 9 * Math.max(0.35, p);
        ctx.beginPath();
        ctx.arc(reach * 0.72, -18, 96 + p * 26, -0.88, 0.88);
        ctx.stroke();
      } else if (act.kind === 'kick') {
        // ② クレセントウェーブ（案1：黒縁＋鋭利な炎の三日月ブレード＋白熱チップ＋飛び散る火の粉＆スピード線！）
        const p = Math.sin(ph.progress * Math.PI);
        const cx = 42;
        const cy = -8;
        const rOut = 108 + p * 106;
        const thickness = 48 * Math.max(0.45, p);
        const aTail = -1.32;
        const aTip = 0.44;

        // 外側：鋭く尖った三日月ブレード（黒縁＋深紅→オレンジ→白熱イエローの炎グラデ）
        const kGrad = ctx.createLinearGradient(cx, cy - rOut, cx + rOut, cy + rOut * 0.45);
        kGrad.addColorStop(0, '#ff2400');
        kGrad.addColorStop(0.55, '#ff7b00');
        kGrad.addColorStop(0.86, '#ffe047');
        kGrad.addColorStop(1, '#ffffff');

        ctx.beginPath();
        ctx.arc(cx, cy, rOut, aTail, aTip, false);
        // 先端を鋭利な炎の矢じりに尖らせて内側円弧へ戻す！
        const tipX = cx + Math.cos(aTip + 0.08) * (rOut + 14);
        const tipY = cy + Math.sin(aTip + 0.08) * (rOut + 14);
        ctx.lineTo(tipX, tipY);
        ctx.arc(cx - 10, cy - 4, Math.max(24, rOut - thickness), aTip, aTail, true);
        ctx.closePath();
        ctx.fillStyle = kGrad;
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 5.2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        // 内側の白熱コア三日月（斬撃のキレ！）
        ctx.beginPath();
        ctx.arc(cx + 2, cy, rOut - 10, aTail + 0.38, aTip, false);
        ctx.arc(cx - 6, cy - 2, Math.max(20, rOut - thickness * 0.56), aTip, aTail + 0.38, true);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 252, 196, 0.92)';
        ctx.fill();

        // 飛び散るコミック火の粉＆スピード線（5粒）
        for (let i = 0; i < 5; i++) {
          const ea = aTail + 0.25 + i * 0.32;
          const er = rOut + 14 + (i % 2) * 16;
          const ex = cx + Math.cos(ea) * er;
          const ey = cy + Math.sin(ea) * er;
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(ea + Math.PI / 2);
          ctx.fillStyle = i % 2 === 0 ? '#ffe047' : '#ff5500';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-10, 0); ctx.lineTo(0, -4.5); ctx.lineTo(12, 0); ctx.lineTo(0, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else if (act.kind === 'guard') {
        const pulse = 1 + 0.03 * Math.sin(now * 0.025);
        const isCracked = (f.guardHp ?? 2) <= 1;
        const shieldSz = 268 * pulse;
        const shieldImg = this.vfxImgs?.shield;
        if (shieldImg && shieldImg.complete && shieldImg.naturalWidth > 0) {
          ctx.save();
          ctx.globalAlpha = 0.88;
          ctx.drawImage(shieldImg, -shieldSz * 0.44, -shieldSz * 0.52, shieldSz, shieldSz);
          // 耐久残り1（ヒビ割れ状態）はシールド自体を鮮やかな赤で点滅させる！
          if (isCracked) {
            const redShield = this.getRedTintedShieldCanvas(shieldImg);
            if (redShield) {
              const blinkAlpha = 0.25 + 0.72 * (0.5 + 0.5 * Math.sin(now * 0.026));
              ctx.globalAlpha = blinkAlpha;
              ctx.drawImage(redShield, -shieldSz * 0.44, -shieldSz * 0.52, shieldSz, shieldSz);
            }
          }
          ctx.restore();
        } else {
          const blinkOn = isCracked && Math.sin(now * 0.026) > 0;
          ctx.fillStyle = blinkOn ? 'rgba(255, 36, 66, 0.34)' : 'rgba(56, 189, 248, 0.22)';
          ctx.strokeStyle = blinkOn ? '#ff2442' : '#38bdf8';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(0, -12, 122 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 頭上ミニ識別マーカー（v12.27: 5芒星スピニングピヨ星＆3Dジュエル識別シェブロンへ刷新！）
    const appSt = getAppSettings();
    const tagY = -FIGHTER_DRAW_SIZE * 0.52;
    if (this.koSequence && f.hp <= 0) {
      // 敗者頭上の立体5芒星スピニングピヨ星＆3D「K.O.!」バッジ
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const ang = now * 0.0075 + (i * Math.PI * 2) / 3;
        const sx = Math.cos(ang) * 48;
        const sy = tagY - 8 + Math.sin(ang) * 12;
        const rOut = 9.5 + Math.sin(now * 0.014 + i) * 1.6;
        const rIn = rOut * 0.45;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(now * 0.009 + i);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? rOut : rIn;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        const sg = ctx.createLinearGradient(0, -rOut, 0, rOut);
        if (i % 2 === 0) {
          sg.addColorStop(0, '#fff9b0');
          sg.addColorStop(0.55, '#ffe047');
          sg.addColorStop(1, '#f59e0b');
        } else {
          sg.addColorStop(0, '#ffc2d4');
          sg.addColorStop(0.55, '#ff3b6b');
          sg.addColorStop(1, '#be123c');
        }
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = 2.1;
        ctx.stroke();
        ctx.restore();
      }
      ctx.font = '900 23px "Luckiest Guy", "RocknRoll One", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8.5;
      ctx.strokeText('K.O.!', 0, tagY - 28);
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 5;
      ctx.strokeText('K.O.!', 0, tagY - 28);
      const koG = ctx.createLinearGradient(0, tagY - 46, 0, tagY - 24);
      koG.addColorStop(0, '#ff85a1');
      koG.addColorStop(0.5, '#ff2442');
      koG.addColorStop(1, '#b91c1c');
      ctx.fillStyle = koG;
      ctx.fillText('K.O.!', 0, tagY - 28);
      ctx.restore();
    } else if (this.koSequence && this.koSequence.winner === f && !this.koBanner) {
      // 勝者頭上の金色「WIN!」マーカー（中央KOバナー表示中は文字被りゼロのため省略）
      ctx.save();
      ctx.font = '900 22px "Luckiest Guy", "RocknRoll One", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 6;
      ctx.fillStyle = '#ffe047';
      ctx.strokeText('WIN!', 0, tagY - 18);
      ctx.fillText('WIN!', 0, tagY - 18);
      ctx.restore();
    } else {
      // 3D光沢ジュエル識別シェブロン（GAME 01/02パレット完全統一）
      ctx.save();
      const isP1Tag = f.owner === 'p1';
      ctx.shadowColor = 'rgba(18, 10, 42, 0.36)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      const tg = ctx.createLinearGradient(0, tagY - 14, 0, tagY + 3);
      if (isP1Tag) {
        tg.addColorStop(0, '#7df0ff');
        tg.addColorStop(0.55, '#0ea5e9');
        tg.addColorStop(1, '#0369a1');
      } else {
        tg.addColorStop(0, '#ff9bd0');
        tg.addColorStop(0.55, '#f43f8e');
        tg.addColorStop(1, '#be125c');
      }
      ctx.fillStyle = tg;
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-11, tagY - 13);
      ctx.lineTo(11, tagY - 13);
      ctx.lineTo(0, tagY + 3);
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();
      // 上端ガラス光沢
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-7.5, tagY - 10.5);
      ctx.lineTo(7.5, tagY - 10.5);
      ctx.stroke();
      if (appSt.colorblindAssist) {
        ctx.font = '900 13px "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = 3;
        const sym = isP1Tag ? '★' : '◆';
        ctx.strokeText(sym, 0, tagY - 17);
        ctx.fillText(sym, 0, tagY - 17);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * GAME 01・02 と完全統一した商用3Dトイ格ゲーHUD：
   * 斜めウィング3Dガラスプレート（P1シアン／P2ローズピンク）＋傾き白枠ポートレート＋
   * 3D立体HPゲージ＆遅延赤ダメージバー＋SPゲージ＋中央3Dルビー＆ゴールド「ROUND」クレスト！
   */
  drawArcadeHUD(ctx, view, now) {
    if (this._legacyRagdollRender) {
      this._drawLegacyArcadeHUD(ctx, view, now);
      return;
    }

    const { isCompact } = view;
    const appSt = getAppSettings();
    const hm = this.computeHudLayout(view);
    const { centerX, centerBadgeW, leftX, rightX, sideW, hudTopY, hudCardH } = hm;

    const drawSlantedWingPath = (x, y, w, h, slant, isLeft) => {
      const r = isCompact ? 11 : 14;
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w, y);
        ctx.lineTo(x + w - slant, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
      } else {
        ctx.moveTo(x, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + slant, y + h);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    };

    const drawFighterPlaque = (x, f, dispName, wins, isP1) => {
      const slant = isCompact ? 11 : 15;
      const padX = isCompact ? 7 : 10;
      const avSz = isCompact ? 42 : 54;
      const avX = isP1 ? (x + padX) : (x + sideW - padX - avSz);
      const avY = hudTopY + (hudCardH - avSz) * 0.5;
      const innerInset = slant + (isCompact ? 5 : 7);
      const barAreaX = isP1 ? (avX + avSz + (isCompact ? 7 : 10)) : (x + innerInset);
      const barAreaRight = isP1 ? (x + sideW - innerInset) : (avX - (isCompact ? 7 : 10));
      const barAreaW = Math.max(66, barAreaRight - barAreaX);
      const inRage = this.isInRage(f);
      const tp = f.typeProfile || RAGDOLL_SP_TYPES.power;

      ctx.save();
      // 1) 3D 斜めウィング・ガラスプレート本体（GAME 01・02 完全統一パレット）
      ctx.save();
      ctx.shadowColor = 'rgba(14, 8, 36, 0.38)';
      ctx.shadowBlur = isCompact ? 10 : 14;
      ctx.shadowOffsetY = isCompact ? 3 : 4;
      drawSlantedWingPath(x, hudTopY, sideW, hudCardH, slant, isP1);
      const cardGrad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudCardH);
      if (isP1) {
        cardGrad.addColorStop(0, '#56e6ff');
        cardGrad.addColorStop(0.42, '#0ea5e9');
        cardGrad.addColorStop(1, '#0369a1');
      } else {
        cardGrad.addColorStop(0, '#ff7ec4');
        cardGrad.addColorStop(0.42, '#f43f8e');
        cardGrad.addColorStop(1, '#be125c');
      }
      ctx.fillStyle = cardGrad;
      ctx.fill();
      ctx.restore();

      // 上端ガラス光沢ハイライト
      ctx.save();
      drawSlantedWingPath(x, hudTopY, sideW, hudCardH, slant, isP1);
      ctx.clip();
      const gloss = ctx.createLinearGradient(0, hudTopY, 0, hudTopY + hudCardH * 0.48);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(x, hudTopY, sideW, hudCardH * 0.48);
      ctx.restore();

      // 外枠ネイビーリム ＋ 内側ホワイト／RAGEゴールドリム
      drawSlantedWingPath(x, hudTopY, sideW, hudCardH, slant, isP1);
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = isCompact ? 3.2 : 4;
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = inRage
        ? (Math.sin(now * 0.024) > 0 ? '#ffe047' : '#ff6a00')
        : 'rgba(255, 255, 255, 0.84)';
      ctx.lineWidth = inRage ? 2.4 : 1.6;
      drawSlantedWingPath(x + 1.5, hudTopY + 1.5, sideW - 3, hudCardH - 3, Math.max(6, slant - 1), isP1);
      ctx.stroke();
      ctx.restore();

      // 2) 傾き白枠ポラロイド風プレイヤー画像アバター（GAME 01・02 共通アイデンティティ！）
      ctx.save();
      ctx.translate(avX + avSz * 0.5, avY + avSz * 0.5);
      ctx.rotate(isP1 ? -0.055 : 0.055);
      ctx.shadowColor = 'rgba(14, 8, 36, 0.36)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(-avSz * 0.5, -avSz * 0.5, avSz, avSz, 9);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        f.fighter,
        now < f.hurtUntil || f.hp <= 0
      );
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, -avSz * 0.5 + 3, -avSz * 0.5 + 3, avSz - 6, avSz - 6, 6);
      }
      if (f.hp <= 0) {
        ctx.fillStyle = 'rgba(20, 8, 32, 0.58)';
        ctx.beginPath();
        ctx.roundRect(-avSz * 0.5 + 3, -avSz * 0.5 + 3, avSz - 6, avSz - 6, 6);
        ctx.fill();
        ctx.save();
        ctx.rotate(-0.14);
        ctx.font = `900 ${isCompact ? 13 : 16}px "Luckiest Guy", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#ff3b5c';
        ctx.strokeText('K.O.', 0, -2);
        ctx.fillText('K.O.', 0, -2);
        ctx.restore();
      }
      // 下端タイプミニカプセル
      const pillH = isCompact ? 11 : 12.5;
      ctx.fillStyle = tp.color;
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-avSz * 0.5 + 1, avSz * 0.5 - pillH, avSz - 2, pillH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.font = `900 ${isCompact ? 7.8 : 8.6}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tp.statLabel, 0, avSz * 0.5 - pillH * 0.5 + 0.5, avSz - 6);
      ctx.restore();

      // 3) 上段：プレイヤー名 ＋ 立体ゴールド勝利星★
      const nameStr = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      const starR = isCompact ? 5.4 : 6.8;
      const starGap = isCompact ? 12.5 : 15.5;
      const starsTotalW = this.targetWins * starGap + 4;
      const nameMaxW = Math.max(44, barAreaW - starsTotalW - 4);
      const nameY = hudTopY + (isCompact ? 14.5 : 17.5);
      ctx.font = `900 ${isCompact ? 11.5 : 14}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 3.4;
      ctx.fillStyle = '#ffffff';
      const nameX = isP1 ? barAreaX + 1 : (barAreaX + barAreaW - 1);
      ctx.strokeText(nameStr, nameX, nameY, nameMaxW);
      ctx.fillText(nameStr, nameX, nameY, nameMaxW);

      const starY = hudTopY + (isCompact ? 10.5 : 12.5);
      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? (barAreaX + barAreaW - starR - i * starGap)
          : (barAreaX + starR + i * starGap);
        const filled = i < wins;
        ctx.save();
        ctx.translate(sx, starY);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? starR : starR * 0.46;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        if (filled) {
          const sg = ctx.createLinearGradient(0, -starR, 0, starR);
          sg.addColorStop(0, '#fff7a8');
          sg.addColorStop(0.55, '#ffd43b');
          sg.addColorStop(1, '#f59e0b');
          ctx.fillStyle = sg;
        } else {
          ctx.fillStyle = 'rgba(18, 10, 42, 0.52)';
        }
        ctx.fill();
        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // 4) 中段：3D立体ベベルHPバー（中央へ向かって減る本格格ゲー仕様＋赤い追従ダメージトレイル！）
      const hpBarY = hudTopY + (isCompact ? 20 : 24);
      const hpBarH = isCompact ? 19 : 24;
      const hpRatio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));
      const dispRatio = Math.max(hpRatio, Math.min(1, f.displayHp / Math.max(1, f.maxHp)));

      ctx.fillStyle = 'rgba(14, 8, 34, 0.88)';
      ctx.strokeStyle = inRage
        ? (Math.sin(now * 0.024) > 0 ? '#ffe047' : '#ff4d00')
        : 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = inRage ? 2.8 : 2.1;
      ctx.beginPath();
      ctx.roundRect(barAreaX, hpBarY, barAreaW, hpBarH, 7);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(barAreaX + 2, hpBarY + 2, barAreaW - 4, hpBarH - 4, 5);
      ctx.clip();

      const innerW = barAreaW - 4;
      const innerH = hpBarH - 4;
      if (dispRatio > hpRatio) {
        const redW = innerW * dispRatio;
        const redX = isP1 ? (barAreaX + 2 + innerW - redW) : (barAreaX + 2);
        ctx.fillStyle = '#ff2a55';
        ctx.fillRect(redX, hpBarY + 2, redW, innerH);
      }

      if (hpRatio > 0) {
        const fillW = innerW * hpRatio;
        const fillX = isP1 ? (barAreaX + 2 + innerW - fillW) : (barAreaX + 2);
        const grad = ctx.createLinearGradient(barAreaX, hpBarY, barAreaX + barAreaW, hpBarY);
        if (hpRatio <= 0.25) {
          grad.addColorStop(0, '#ff1e42');
          grad.addColorStop(1, '#ff7300');
        } else if (hpRatio <= 0.52) {
          grad.addColorStop(0, '#f59e0b');
          grad.addColorStop(1, '#fde047');
        } else {
          grad.addColorStop(0, isP1 ? '#16c964' : '#a3e635');
          grad.addColorStop(1, isP1 ? '#a3e635' : '#16c964');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(fillX, hpBarY + 2, fillW, innerH);

        const hlGrad = ctx.createLinearGradient(0, hpBarY + 2, 0, hpBarY + 2 + innerH * 0.52);
        hlGrad.addColorStop(0, 'rgba(255, 255, 255, 0.46)');
        hlGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = hlGrad;
        ctx.fillRect(fillX, hpBarY + 2, fillW, innerH * 0.52);
      }
      ctx.restore();

      ctx.font = `900 ${isCompact ? 11 : 13}px "Lilita One", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 3.2;
      ctx.fillStyle = f.hp <= 0 ? '#ff6b8b' : '#ffffff';
      const hpNum = f.hp <= 0 ? 0 : Math.ceil(f.hp);
      const hpTxt = `${hpNum}/${f.maxHp}`;
      const hpTxtX = isP1 ? (barAreaX + 7) : (barAreaX + barAreaW - 7);
      ctx.strokeText(hpTxt, hpTxtX, hpBarY + hpBarH * 0.5 + 0.5);
      ctx.fillText(hpTxt, hpTxtX, hpBarY + hpBarH * 0.5 + 0.5);
      ctx.textBaseline = 'alphabetic';

      // 5) 下段：3D SPゲージバー
      const spY = hpBarY + hpBarH + (isCompact ? 4.5 : 5.5);
      const spH = isCompact ? 7.5 : 9.5;
      const spRatio = Math.max(0, Math.min(1, (f.spGauge || 0) / 100));
      ctx.fillStyle = 'rgba(14, 8, 34, 0.82)';
      ctx.strokeStyle = spRatio >= 1 ? '#ffe047' : 'rgba(255, 255, 255, 0.62)';
      ctx.lineWidth = spRatio >= 1 ? 1.8 : 1.3;
      ctx.beginPath();
      ctx.roundRect(barAreaX, spY, barAreaW, spH, 5);
      ctx.fill();
      ctx.stroke();

      if (spRatio > 0) {
        const sw = Math.max(4, (barAreaW - 2) * spRatio);
        const sx = isP1 ? (barAreaX + 1) : (barAreaX + barAreaW - 1 - sw);
        const spGrad = ctx.createLinearGradient(sx, spY, sx, spY + spH);
        if (spRatio >= 1) {
          spGrad.addColorStop(0, '#fff9b0');
          spGrad.addColorStop(0.5, '#ffe047');
          spGrad.addColorStop(1, '#f59e0b');
        } else {
          spGrad.addColorStop(0, '#ffffff');
          spGrad.addColorStop(0.28, tp.color);
          spGrad.addColorStop(1, tp.color);
        }
        ctx.fillStyle = spGrad;
        ctx.beginPath();
        ctx.roundRect(sx, spY + 1, sw, spH - 2, 4);
        ctx.fill();
      }

      // 格ゲー風コンボ数カウンター（KO演出中はWIN!表示と干渉しないよう非表示）
      const cb = this.comboBanner?.[f.owner];
      if (cb && !this.koSequence && now - cb.born < cb.dur) {
        const cp = (now - cb.born) / cb.dur;
        const popSc = cp < 0.14 ? (0.72 + 0.42 * EASINGS.easeOutBack(cp / 0.14)) : (cp < 0.24 ? (1.14 - 0.14 * ((cp - 0.14) / 0.10)) : 1.0);
        const alpha = cp > 0.78 ? Math.max(0, (1 - cp) / 0.22) : 1;
        const cx = isP1 ? (barAreaX + 6) : (barAreaX + barAreaW - 6);
        const cy = hudTopY + hudCardH + (isCompact ? 22 : 28);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, cy);
        ctx.scale(popSc, popSc);
        ctx.textAlign = isP1 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const hitFontSz = isCompact ? 26 : 34;
        ctx.font = `900 ${hitFontSz}px "Luckiest Guy", "RocknRoll One", sans-serif`;
        const hitLabel = `${cb.count} HITS${cb.count >= 3 ? '!!' : '!'}`;
        // 3D立体ダブルストローク＋メタリック縦グラデ
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = isCompact ? 9 : 11.5;
        ctx.strokeText(hitLabel, 0, 0);
        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = isCompact ? 6 : 7.5;
        ctx.strokeText(hitLabel, 0, 0);
        const cg = ctx.createLinearGradient(0, -hitFontSz * 0.5, 0, hitFontSz * 0.5);
        if (cb.isAir) {
          cg.addColorStop(0, '#e0faff');
          cg.addColorStop(0.5, '#38bdf8');
          cg.addColorStop(1, '#0284c7');
        } else {
          cg.addColorStop(0, '#fff9b0');
          cg.addColorStop(0.48, '#ffd43b');
          cg.addColorStop(1, '#ff6b00');
        }
        ctx.fillStyle = cg;
        ctx.fillText(hitLabel, 0, 0);
        if (cb.isAir) {
          ctx.font = `900 ${isCompact ? 11 : 13.5}px "M PLUS Rounded 1c", sans-serif`;
          ctx.lineWidth = 4;
          ctx.fillStyle = '#ffffff';
          ctx.strokeText('AIR COMBO +20%', 0, isCompact ? 19 : 24);
          ctx.fillText('AIR COMBO +20%', 0, isCompact ? 19 : 24);
        }
        ctx.restore();
      }

      ctx.restore();
    };

    drawFighterPlaque(leftX, this.p1, this.p1Name, this.p1Wins, true);
    drawFighterPlaque(rightX, this.p2, this.p2Name, this.p2Wins, false);

    // 中央 ROUND 3Dクレスト（GAME 01 承認済みのルビー＆ゴールド立体エンブレムを完全統一採用！）
    ctx.save();
    const crestCenterY = hudTopY + hudCardH * 0.5;
    const emblem = this.roundEmblemImg;
    if (emblem && emblem.complete && emblem.naturalWidth > 0) {
      const targetW = centerBadgeW + (isCompact ? 10 : 16);
      const ratio = emblem.naturalHeight / Math.max(1, emblem.naturalWidth);
      const targetH = Math.min(hudCardH + 14, targetW * ratio);
      const drawW = targetH / Math.max(0.1, ratio);
      ctx.shadowColor = 'rgba(14, 8, 36, 0.36)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.drawImage(emblem, centerX - drawW * 0.5, crestCenterY - targetH * 0.5, drawW, targetH);
      ctx.shadowColor = 'transparent';
    } else {
      ctx.fillStyle = '#8b1238';
      ctx.strokeStyle = '#ffe066';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(centerX - centerBadgeW * 0.5, hudTopY + 2, centerBadgeW, hudCardH - 4, 14);
      ctx.fill();
      ctx.stroke();
    }

    // クレスト中央ルビー盾の内側へ余白たっぷり2段表示（左右装飾メダルに絶対に被らないサイズ！）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${isCompact ? 10 : 12}px "Luckiest Guy", "M PLUS Rounded 1c", sans-serif`;
    ctx.strokeStyle = '#24081c';
    ctx.lineWidth = 3.2;
    ctx.fillStyle = '#ffe875';
    ctx.strokeText('ROUND', centerX, crestCenterY - (isCompact ? 8.5 : 11));
    ctx.fillText('ROUND', centerX, crestCenterY - (isCompact ? 8.5 : 11));

    ctx.font = `900 ${isCompact ? 20 : 26}px "Luckiest Guy", sans-serif`;
    ctx.lineWidth = 4.6;
    ctx.fillStyle = '#ffffff';
    ctx.strokeText(String(this.currentRound), centerX, crestCenterY + (isCompact ? 8.5 : 10.5));
    ctx.fillText(String(this.currentRound), centerX, crestCenterY + (isCompact ? 8.5 : 10.5));
    ctx.restore();
  }

  /**
   * Before/After 比較用の旧HUD描画（通常プレイ時は未使用）
   */
  _drawLegacyArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    const rightSafePad = isCompact ? 76 : 96;
    const leftPad = isCompact ? 10 : Math.max(96, Math.floor(cssW * 0.05));
    const centerBadgeW = isCompact ? 92 : 124;
    const availSideW = Math.min(
      cssW * 0.5 - centerBadgeW * 0.5 - leftPad - 8,
      cssW * 0.5 - centerBadgeW * 0.5 - rightSafePad - 8
    );
    const sideW = Math.max(150, Math.min(390, Math.floor(availSideW)));
    const leftX = Math.max(8, Math.floor(cssW * 0.5 - centerBadgeW * 0.5 - 8 - sideW));
    const rightX = Math.floor(cssW * 0.5 + centerBadgeW * 0.5 + 8);

    const drawFighterBar = (x, f, dispName, wins, isP1) => {
      const avSz = isCompact ? 46 : 58;
      const avX = isP1 ? x : (x + sideW - avSz);
      const avY = hudTopY + (hudCardH - avSz) * 0.5;
      const barAreaX = isP1 ? (avX + avSz + 7) : x;
      const barAreaW = Math.max(70, sideW - avSz - 7);

      ctx.save();
      // 1) プレイヤー画像アバター枠（タイプバッジ付き）
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = isP1 ? '#00b4ff' : '#ff2d78';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(avX, avY, avSz, avSz, 10);
      ctx.fill();
      ctx.stroke();

      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        f.fighter,
        now < f.hurtUntil || f.hp <= 0
      );
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, avX + 2, avY + 2, avSz - 4, avSz - 4, 8);
      }
      // KOされた側のアバターには暗幕＋赤い「K.O.」スタンプを即表示！
      if (f.hp <= 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(20, 8, 32, 0.56)';
        ctx.beginPath();
        ctx.roundRect(avX + 2, avY + 2, avSz - 4, avSz - 4, 8);
        ctx.fill();
        ctx.translate(avX + avSz * 0.5, avY + avSz * 0.44);
        ctx.rotate(-0.18);
        ctx.font = `900 ${isCompact ? 13 : 16}px "Luckiest Guy", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#ff3b5c';
        ctx.strokeText('K.O.', 0, 0);
        ctx.fillText('K.O.', 0, 0);
        ctx.restore();
      }

      const tp = f.typeProfile || RAGDOLL_SP_TYPES.power;
      ctx.fillStyle = tp.color;
      ctx.beginPath();
      ctx.roundRect(avX, avY + avSz - 12, avSz, 12, 4);
      ctx.fill();
      ctx.font = '900 8.5px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tp.statLabel, avX + avSz * 0.5, avY + avSz - 5.5, avSz - 2);
      ctx.textBaseline = 'alphabetic';

      // 2) 上段：プレイヤー名 ＋ 勝利星★
      const nameStr = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 12 : 14.5}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.5;
      ctx.fillStyle = '#ffffff';
      const nameX = isP1 ? barAreaX + 2 : (barAreaX + barAreaW - 2);
      const nameY = hudTopY + (isCompact ? 13 : 16);
      ctx.strokeText(nameStr, nameX, nameY, barAreaW - 56);
      ctx.fillText(nameStr, nameX, nameY, barAreaW - 56);

      const starR = isCompact ? 5.5 : 7;
      const starGap = isCompact ? 13 : 16;
      const starY = hudTopY + (isCompact ? 9 : 11);
      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? (barAreaX + barAreaW - starR - i * starGap)
          : (barAreaX + starR + i * starGap);
        const filled = i < wins;
        ctx.save();
        ctx.translate(sx, starY);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? starR : starR * 0.45;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = filled ? '#ffe047' : 'rgba(20, 11, 46, 0.55)';
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // 3) メインHPバー（中央へ向かって減る本格格ゲー仕様＋赤い追従ダメージバー！）
      const hpBarY = hudTopY + (isCompact ? 19 : 23);
      const hpBarH = isCompact ? 20 : 25;
      const hpRatio = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));
      const dispRatio = Math.max(hpRatio, Math.min(1, f.displayHp / Math.max(1, f.maxHp)));

      const inRage = this.isInRage(f);
      ctx.fillStyle = 'rgba(18, 10, 42, 0.88)';
      ctx.strokeStyle = inRage
        ? (Math.sin(now * 0.024) > 0 ? '#ff4d00' : '#ffe047')
        : '#ffffff';
      ctx.lineWidth = inRage ? 3.2 : 2.6;
      ctx.beginPath();
      ctx.roundRect(barAreaX, hpBarY, barAreaW, hpBarH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(barAreaX + 2, hpBarY + 2, barAreaW - 4, hpBarH - 4, 6);
      ctx.clip();

      const innerW = barAreaW - 4;
      const innerH = hpBarH - 4;
      // 遅延減少の赤いダメージトレイル
      if (dispRatio > hpRatio) {
        const redW = innerW * dispRatio;
        const redX = isP1 ? (barAreaX + 2 + innerW - redW) : (barAreaX + 2);
        ctx.fillStyle = '#ff2a55';
        ctx.fillRect(redX, hpBarY + 2, redW, innerH);
      }

      // 現在の残HPグラデーション
      if (hpRatio > 0) {
        const fillW = innerW * hpRatio;
        const fillX = isP1 ? (barAreaX + 2 + innerW - fillW) : (barAreaX + 2);
        const grad = ctx.createLinearGradient(barAreaX, hpBarY, barAreaX + barAreaW, hpBarY);
        if (hpRatio <= 0.25) {
          grad.addColorStop(0, '#ff1e42');
          grad.addColorStop(1, '#ff6a00');
        } else if (hpRatio <= 0.52) {
          grad.addColorStop(0, '#f59e0b');
          grad.addColorStop(1, '#fde047');
        } else {
          grad.addColorStop(0, isP1 ? '#22c55e' : '#a3e635');
          grad.addColorStop(1, isP1 ? '#a3e635' : '#22c55e');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(fillX, hpBarY + 2, fillW, innerH);
        // 上端ハイライト光沢
        ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.fillRect(fillX, hpBarY + 2, fillW, innerH * 0.40);
      }
      ctx.restore();

      // HP数値表示（見やすくくっきり・0到達時は赤字で明確化！）
      ctx.font = `900 ${isCompact ? 11.5 : 13.5}px "Lilita One", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.2;
      ctx.fillStyle = f.hp <= 0 ? '#ff6b8b' : '#ffffff';
      const hpNum = f.hp <= 0 ? 0 : Math.ceil(f.hp);
      const hpTxt = `${hpNum}/${f.maxHp}`;
      const hpTxtX = isP1 ? (barAreaX + 8) : (barAreaX + barAreaW - 8);
      ctx.strokeText(hpTxt, hpTxtX, hpBarY + hpBarH * 0.5 + 0.5);
      ctx.fillText(hpTxt, hpTxtX, hpBarY + hpBarH * 0.5 + 0.5);
      ctx.textBaseline = 'alphabetic';

      // 4) 下段：SPゲージバー
      const spY = hpBarY + hpBarH + 5;
      const spH = isCompact ? 8 : 10;
      const spRatio = Math.max(0, Math.min(1, (f.spGauge || 0) / 100));
      ctx.fillStyle = 'rgba(18, 10, 42, 0.78)';
      ctx.strokeStyle = spRatio >= 1 ? '#ffe047' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(barAreaX, spY, barAreaW, spH, 5);
      ctx.fill();
      ctx.stroke();

      if (spRatio > 0) {
        const sw = Math.max(4, (barAreaW - 2) * spRatio);
        const sx = isP1 ? (barAreaX + 1) : (barAreaX + barAreaW - 1 - sw);
        ctx.fillStyle = spRatio >= 1 ? '#ffe047' : tp.color;
        ctx.beginPath();
        ctx.roundRect(sx, spY + 1, sw, spH - 2, 4);
        ctx.fill();
      }

      // 格ゲー風コンボ数カウンター（2 HITS! / 3 HITS!! / AIR COMBO! をHPバー直下へドカンとポップ表示！KO演出中はWIN!表示と干渉しないよう非表示）
      const cb = this.comboBanner?.[f.owner];
      if (cb && !this.koSequence && now - cb.born < cb.dur) {
        const cp = (now - cb.born) / cb.dur;
        const popSc = cp < 0.14 ? (0.72 + 0.42 * EASINGS.easeOutBack(cp / 0.14)) : (cp < 0.24 ? (1.14 - 0.14 * ((cp - 0.14) / 0.10)) : 1.0);
        const alpha = cp > 0.78 ? Math.max(0, (1 - cp) / 0.22) : 1;
        const cx = isP1 ? (barAreaX + 6) : (barAreaX + barAreaW - 6);
        const cy = spY + spH + (isCompact ? 24 : 30);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(cx, cy);
        ctx.scale(popSc, popSc);
        ctx.textAlign = isP1 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.font = `900 ${isCompact ? 26 : 34}px "Luckiest Guy", "RocknRoll One", sans-serif`;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = isCompact ? 6.5 : 8;
        ctx.fillStyle = cb.isAir ? '#38bdf8' : '#ffe047';
        const hitLabel = `${cb.count} HITS${cb.count >= 3 ? '!!' : '!'}`;
        ctx.strokeText(hitLabel, 0, 0);
        ctx.fillText(hitLabel, 0, 0);
        if (cb.isAir) {
          ctx.font = `900 ${isCompact ? 11.5 : 14}px "M PLUS Rounded 1c", sans-serif`;
          ctx.lineWidth = 4;
          ctx.fillStyle = '#ffffff';
          ctx.strokeText('AIR COMBO +20%', 0, isCompact ? 19 : 24);
          ctx.fillText('AIR COMBO +20%', 0, isCompact ? 19 : 24);
        }
        ctx.restore();
      }
      ctx.restore();
    };

    drawFighterBar(leftX, this.p1, this.p1Name, this.p1Wins, true);
    drawFighterBar(rightX, this.p2, this.p2Name, this.p2Wins, false);

    // 中央 ROUND プレート（力関係表記なしで中央にスッキリ配置！）
    const bx = cssW * 0.5 - centerBadgeW * 0.5;
    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(bx, hudTopY, centerBadgeW, hudCardH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${isCompact ? 17 : 22}px "Luckiest Guy", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`ROUND ${this.currentRound}`, cssW * 0.5, hudTopY + hudCardH * 0.5 + 1);
    ctx.restore();
  }

  drawSpCutinOverlay(ctx, view, now) {
    const ci = this.spCutin;
    if (!ci) return;
    const p = Math.min(1, (now - ci.startAt) / Math.max(1, ci.dur));
    const { cssW, cssH, isCompact } = view;
    ctx.save();
    // シネマティック暗転ビネット（中央がほのかに明るく主役が映える！）
    const bgVig = ctx.createRadialGradient(cssW * 0.5, cssH * 0.5, 40, cssW * 0.5, cssH * 0.5, Math.max(cssW, cssH) * 0.72);
    bgVig.addColorStop(0, ci.counterSp ? 'rgba(30, 14, 66, 0.62)' : 'rgba(26, 12, 58, 0.56)');
    bgVig.addColorStop(1, 'rgba(8, 4, 22, 0.86)');
    ctx.fillStyle = bgVig;
    ctx.fillRect(0, 0, cssW, cssH);

    const drawBandPolish = (bandH, isCrit = false) => {
      // 上端ガラス光沢＆スピードストリーク
      const gloss = ctx.createLinearGradient(0, -bandH * 0.5, 0, 0);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(-cssW, -bandH * 0.5, cssW * 2, bandH * 0.5);

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 3;
      const drift = (now * 1.4) % 240;
      for (let i = -3; i <= 3; i++) {
        const y = i * (bandH * 0.14);
        const x = ((i * 190 + drift) % (cssW * 1.4)) - cssW * 0.7;
        ctx.beginPath();
        ctx.moveTo(x - 160, y);
        ctx.lineTo(x + 160, y);
        ctx.stroke();
      }
      ctx.restore();

      // 上下3Dメタリックゴールド＋ネイビー二重フレーム
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-cssW, -bandH * 0.5); ctx.lineTo(cssW, -bandH * 0.5);
      ctx.moveTo(-cssW, bandH * 0.5); ctx.lineTo(cssW, bandH * 0.5);
      ctx.stroke();
      ctx.strokeStyle = isCrit ? '#fff3a0' : '#ffe066';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(-cssW, -bandH * 0.5); ctx.lineTo(cssW, -bandH * 0.5);
      ctx.moveTo(-cssW, bandH * 0.5); ctx.lineTo(cssW, bandH * 0.5);
      ctx.stroke();
    };

    const draw3DText = (txt, x, y, fontStr, topCol, midCol, botCol, wOut, wIn) => {
      ctx.font = fontStr;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = wOut;
      ctx.strokeText(txt, x, y);
      ctx.strokeStyle = '#180d36';
      ctx.lineWidth = wIn;
      ctx.strokeText(txt, x, y);
      const tg = ctx.createLinearGradient(0, y - 22, 0, y + 22);
      tg.addColorStop(0, topCol);
      tg.addColorStop(0.5, midCol);
      tg.addColorStop(1, botCol);
      ctx.fillStyle = tg;
      ctx.fillText(txt, x, y);
    };

    // 案A：暗転返しスプリットカットイン（VS ダブルSP相殺クラッシュ演出!!）
    if (ci.counterSp?.actor) {
      const cP = Math.min(1, (now - ci.counterSp.triggeredAt) / 360);
      const profA = ci.actor?.typeProfile || RAGDOLL_SP_TYPES.power;
      const profB = ci.counterSp.actor?.typeProfile || RAGDOLL_SP_TYPES.speed;
      const colsA = profA.bandGrad || ['#ff7b00', '#ffe047', '#ff2d78'];
      const colsB = profB.bandGrad || ['#00b4ff', '#38bdf8', '#c084fc'];
      const bandH = isCompact ? 128 : 168;

      ctx.save();
      ctx.translate(cssW * 0.5, cssH * 0.5);
      ctx.rotate(-0.075);

      const gradL = ctx.createLinearGradient(-cssW * 0.6, 0, 0, 0);
      gradL.addColorStop(0, colsA[0]);
      gradL.addColorStop(1, colsA[2]);
      ctx.fillStyle = gradL;
      ctx.fillRect(-cssW, -bandH * 0.5, cssW, bandH);

      const gradR = ctx.createLinearGradient(0, 0, cssW * 0.6, 0);
      gradR.addColorStop(0, colsB[2]);
      gradR.addColorStop(1, colsB[0]);
      ctx.fillStyle = gradR;
      ctx.fillRect(0, -bandH * 0.5, cssW, bandH);

      drawBandPolish(bandH, true);

      // 中央の黄金稲妻スプリット＋発光コア
      ctx.save();
      ctx.shadowColor = '#ffe047';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(16, -bandH * 0.56); ctx.lineTo(-10, 0); ctx.lineTo(10, 0); ctx.lineTo(-16, bandH * 0.56);
      ctx.stroke();
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();

      const spSz = isCompact ? 114 : 154;
      const spA = getFighterActionDrawable(ci.actor.fighter, 'sp') || getFighterDrawable(ci.actor.fighter, false);
      const spB = getFighterActionDrawable(ci.counterSp.actor.fighter, 'sp') || getFighterDrawable(ci.counterSp.actor.fighter, false);
      const slideIn = EASINGS.easeOutCubic(Math.min(1, cP * 1.8)) * 26;
      if (spA) ctx.drawImage(spA, -cssW * 0.34 + slideIn - spSz * 0.5, -spSz * 0.5, spSz, spSz);
      if (spB) {
        ctx.save();
        ctx.translate(cssW * 0.34 - slideIn, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(spB, -spSz * 0.5, -spSz * 0.5, spSz, spSz);
        ctx.restore();
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      draw3DText('SP CLASH!!', 0, -22, `900 ${isCompact ? 24 : 34}px "Luckiest Guy", sans-serif`, '#fffce0', '#ffe047', '#ff7b00', 11, 7);
      draw3DText('暗転返し相殺!!', 0, 22, `400 ${isCompact ? 24 : 34}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`, '#ffffff', '#e0f2fe', '#7dd3fc', 11, 7);
      ctx.restore();
      ctx.restore();
      return;
    }

    const spProf = ci.actor?.typeProfile || RAGDOLL_SP_TYPES.power;
    const cols = ci.isCritical ? ['#ff1e42', '#ff8c00', '#ffe047'] : (spProf.bandGrad || ['#ff7b00', '#ffe047', '#ff2d78']);
    ctx.save();
    ctx.translate(cssW * 0.5, cssH * 0.5);
    ctx.rotate(-0.085);
    const bandH = isCompact ? 122 : 164;
    const grad = ctx.createLinearGradient(-cssW * 0.6, 0, cssW * 0.6, 0);
    grad.addColorStop(0, cols[0]);
    grad.addColorStop(0.5, cols[1]);
    grad.addColorStop(1, cols[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(-cssW, -bandH * 0.5, cssW * 2, bandH);

    // ファイター背後の放射状スポットライト光輪
    const spotX = -cssW * 0.24 + EASINGS.easeOutCubic(Math.min(1, p * 1.6)) * 30;
    const spSpot = ctx.createRadialGradient(spotX, 0, 12, spotX, 0, bandH * 0.95);
    spSpot.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    spSpot.addColorStop(0.55, 'rgba(255, 232, 128, 0.26)');
    spSpot.addColorStop(1, 'rgba(255, 232, 128, 0)');
    ctx.fillStyle = spSpot;
    ctx.fillRect(-cssW, -bandH * 0.5, cssW * 2, bandH);

    drawBandPolish(bandH, ci.isCritical);

    const sprite = getFighterActionDrawable(ci.actor.fighter, 'sp') || getFighterDrawable(ci.actor.fighter, false);
    if (sprite) {
      const spSz = isCompact ? 122 : 166;
      ctx.save();
      ctx.shadowColor = 'rgba(20, 8, 42, 0.52)';
      ctx.shadowBlur = 14;
      ctx.drawImage(sprite, spotX - spSz * 0.5, -spSz * 0.5, spSz, spSz);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const headerTxt = ci.isCritical ? 'CRITICAL SP!!' : 'SP SMASH!!';
    draw3DText(
      headerTxt,
      cssW * 0.08,
      -24,
      `900 ${isCompact ? 22 : 32}px "Luckiest Guy", sans-serif`,
      '#fffce0',
      ci.isCritical ? '#ffe047' : '#ffffff',
      ci.isCritical ? '#ff5500' : '#bae6fd',
      10,
      6.5
    );
    draw3DText(
      spProf.name,
      cssW * 0.08,
      20,
      `400 ${isCompact ? 24 : 36}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`,
      '#fffef0',
      '#ffe875',
      '#ff9900',
      11.5,
      7.5
    );
    ctx.restore();
    ctx.restore();
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ctx = this.ctx;
    const usePixi = Boolean(
      !this._legacyRagdollRender &&
      this.pixiHost?.ready &&
      !this.pixiHost?.contextLost &&
      this.overlayCanvas &&
      this.overlayCtx
    );
    if (this.canvas?.style) {
      const targetOp = usePixi ? '0' : '1';
      if (this.canvas.style.opacity !== targetOp) this.canvas.style.opacity = targetOp;
    }

    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    const isIce = this.stageMode === 'ice';

    // 1. 全面カバー背景（GAME 01・02 と完全統一した昼の任天堂／マリパ調3Dトイ格闘アリーナ！）
    ctx.save();
    const activeBg = this._legacyRagdollRender
      ? this.bgImg
      : (isIce ? this.stageBgIceImg : this.stageBgStandardImg);
    if (activeBg && activeBg.complete && activeBg.naturalWidth > 0) {
      const bgScale = Math.max(view.cssW / activeBg.naturalWidth, view.cssH / activeBg.naturalHeight);
      const dw = activeBg.naturalWidth * bgScale;
      const dh = activeBg.naturalHeight * bgScale;
      // 下端の3Dステージ台座がキャラ足元（FLOOR_Y）へ綺麗に沿うよう下部寄りアンカーで配置！
      const dy = this._legacyRagdollRender ? ((view.cssH - dh) / 2) : (view.cssH - dh);
      ctx.drawImage(activeBg, (view.cssW - dw) / 2, dy, dw, dh);
    } else {
      const bg = ctx.createLinearGradient(0, 0, 0, view.cssH);
      bg.addColorStop(0, isIce ? '#9be7ff' : '#9ee5ff');
      bg.addColorStop(1, isIce ? '#eefaff' : '#fff3cf');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    if (this._legacyRagdollRender && isIce) {
      ctx.fillStyle = 'rgba(170, 236, 255, 0.26)';
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    ctx.restore();

    // 2. ワールド座標系（KOフィニッシュズーム＋カメラ揺れ込み）
    ctx.save();
    let zoomFactor = 1.0;
    let zoomFocusX = view.cssW * 0.5;
    let zoomFocusY = view.cssH * 0.5;
    if (this.finishZoom) {
      const fz = this.finishZoom;
      const el = now - fz.startAt;
      if (el < fz.zoomInMs) {
        zoomFactor = 1 + 0.30 * EASINGS.easeOutCubic(el / fz.zoomInMs);
      } else if (el < fz.zoomInMs + fz.freezeMs) {
        zoomFactor = 1.30;
      } else {
        const relP = Math.min(1, (el - fz.zoomInMs - fz.freezeMs) / fz.releaseMs);
        zoomFactor = 1.30 - 0.30 * EASINGS.easeOutCubic(relP);
      }
      // KOスロー中は吹っ飛ぶ敗者をリアルタイムにカメラ追尾して「誰がやられたか」を鮮烈に映す！
      const trackX = (fz.trackLoser && this.koSequence?.loser) ? this.koSequence.loser.x : fz.x;
      const trackY = (fz.trackLoser && this.koSequence?.loser) ? (this.koSequence.loser.y - 16) : fz.y;
      zoomFocusX = view.originX + trackX * view.scale;
      zoomFocusY = view.originY + trackY * view.scale;
    }

    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (zoomFactor > 1.001) {
      ctx.translate(view.cssW * 0.5, view.cssH * 0.5);
      ctx.scale(zoomFactor, zoomFactor);
      ctx.translate(-zoomFocusX, -zoomFocusY);
    }
    if (camSample.active) {
      ctx.translate(camSample.x, camSample.y);
    }

    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    // 穴なし・画面全幅の地続き格闘アリーナ床（新3D背景時は美しい3D台座を活かす透光ハイライト＋氷の反射光沢！）
    ctx.save();
    const floorTop = FLOOR_Y - 34;
    if (this._legacyRagdollRender) {
      const floorGrad = ctx.createLinearGradient(0, floorTop, 0, WORLD_H + 80);
      if (isIce) {
        floorGrad.addColorStop(0, '#c8f5ff');
        floorGrad.addColorStop(0.5, '#7ad8ff');
        floorGrad.addColorStop(1, '#0284c7');
      } else {
        floorGrad.addColorStop(0, '#fff4cf');
        floorGrad.addColorStop(0.45, '#ffd84d');
        floorGrad.addColorStop(1, '#ff5c8a');
      }
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-300, floorTop, WORLD_W + 600, WORLD_H - floorTop + 140);

      ctx.strokeStyle = isIce ? 'rgba(255,255,255,0.65)' : 'rgba(28, 16, 59, 0.22)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-300, floorTop);
      ctx.lineTo(WORLD_W + 300, floorTop);
      ctx.stroke();

      ctx.strokeStyle = isIce ? 'rgba(255,255,255,0.45)' : 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(CENTER_X, FLOOR_Y - 2, 190, 26, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(28, 16, 59, 0.14)';
      ctx.lineWidth = 2.5;
      for (let gx = -200; gx <= WORLD_W + 200; gx += 120) {
        ctx.beginPath();
        ctx.moveTo(gx, floorTop);
        ctx.lineTo(CENTER_X + (gx - CENTER_X) * 1.45, WORLD_H + 60);
        ctx.stroke();
      }
    } else {
      // 3Dアリーナ台座を活かした繊細な接地ハイライト＆センターリング
      const ringGrad = ctx.createRadialGradient(CENTER_X, FLOOR_Y - 2, 24, CENTER_X, FLOOR_Y - 2, 240);
      if (isIce) {
        ringGrad.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
        ringGrad.addColorStop(0.65, 'rgba(140, 232, 255, 0.14)');
        ringGrad.addColorStop(1, 'rgba(140, 232, 255, 0)');
      } else {
        ringGrad.addColorStop(0, 'rgba(255, 248, 214, 0.22)');
        ringGrad.addColorStop(0.68, 'rgba(255, 214, 102, 0.10)');
        ringGrad.addColorStop(1, 'rgba(255, 214, 102, 0)');
      }
      ctx.fillStyle = ringGrad;
      ctx.beginPath();
      ctx.ellipse(CENTER_X, FLOOR_Y - 2, 245, 32, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isIce ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 242, 190, 0.42)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(CENTER_X, FLOOR_Y - 2, 184, 22, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (isIce) {
        // 氷ステージ専用の繊細な斜め氷面キラメキ
        const sweep = ((now * 0.09) % 1100) - 180;
        const sheen = ctx.createLinearGradient(sweep - 70, FLOOR_Y - 30, sweep + 70, FLOOR_Y + 34);
        sheen.addColorStop(0, 'rgba(255,255,255,0)');
        sheen.addColorStop(0.5, 'rgba(255,255,255,0.22)');
        sheen.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, FLOOR_Y - 32, WORLD_W, 64);
      }
    }
    ctx.restore();

    // 残像トレイル
    this.trails = this.trails.filter((t) => now - t.born < t.dur);
    for (const tr of this.trails) {
      const p = (now - tr.born) / tr.dur;
      const sprite = getFighterDrawable(tr.fighter, false);
      if (!sprite) continue;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.34;
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.angle);
      ctx.scale(tr.facing, 1);
      ctx.drawImage(sprite, -FIGHTER_DRAW_SIZE * 0.5, -FIGHTER_DRAW_SIZE * 0.5, FIGHTER_DRAW_SIZE, FIGHTER_DRAW_SIZE);
      ctx.restore();
    }

    // ストリートファイター風KOサンバースト集中線＆敗者スポットライト暗転演出！
    if (this.koSequence) {
      const ks = this.koSequence;
      const el = Math.max(0, now - ks.startAt);
      const fadeOut = el > 1250 ? Math.max(0, 1 - (el - 1250) / 450) : 1;
      const lx = ks.loser.x;
      const ly = ks.loser.y - 14;
      ctx.save();
      // 1) KO瞬間（0〜185ms）の鮮烈ホワイト＆レッドインパクトフラッシュ
      if (el < ks.freezeMs && !getAppSettings().reduceFlash) {
        const fp = 1 - el / ks.freezeMs;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.42 * fp})`;
        ctx.fillRect(-400, -300, WORLD_W + 800, WORLD_H + 600);
      }
      // 2) 敗者中心のドラマチック暗幕スポットライト（敗者がくっきり浮き上がる！）
      const spotGrad = ctx.createRadialGradient(lx, ly, 120, lx, ly, 560);
      spotGrad.addColorStop(0, 'rgba(255, 42, 85, 0.08)');
      spotGrad.addColorStop(0.42, `rgba(18, 8, 38, ${0.34 * fadeOut})`);
      spotGrad.addColorStop(1, `rgba(14, 6, 32, ${0.62 * fadeOut})`);
      ctx.fillStyle = spotGrad;
      ctx.fillRect(-400, -300, WORLD_W + 800, WORLD_H + 600);

      // 3) 放射状KOスピード集中線（スト2/6のKO背景演出！）
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(el * 0.0005);
      const rayCount = 20;
      for (let i = 0; i < rayCount; i++) {
        const a = (i * Math.PI * 2) / rayCount;
        ctx.fillStyle = i % 2 === 0
          ? `rgba(255, 224, 71, ${0.22 * fadeOut})`
          : `rgba(255, 42, 85, ${0.18 * fadeOut})`;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a - 0.04) * 145, Math.sin(a - 0.04) * 145);
        ctx.lineTo(Math.cos(a - 0.075) * 900, Math.sin(a - 0.075) * 900);
        ctx.lineTo(Math.cos(a + 0.075) * 900, Math.sin(a + 0.075) * 900);
        ctx.lineTo(Math.cos(a + 0.04) * 145, Math.sin(a + 0.04) * 145);
        ctx.closePath();
        ctx.fill();
      }
      // 敗者を囲む赤い脈動KOリング（PixiJS有効時はGPUソフトリングへ委譲）
      if (!usePixi) {
        ctx.strokeStyle = `rgba(255, 42, 85, ${0.88 * fadeOut})`;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(0, 0, 126 + Math.sin(now * 0.025) * 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    }

    // 2体のビッグキャラ描画（KO時は吹っ飛ぶ敗者を前面に！通常時は攻撃側を前面に！）
    const p1Front = this.koSequence
      ? (this.koSequence.loser === this.p1)
      : Boolean(this.p1.action && !this.p2.action);
    const drawOrder = p1Front ? [this.p2, this.p1] : [this.p1, this.p2];
    for (const f of drawOrder) {
      this.drawFighter(ctx, f, now, usePixi);
    }

    // 衝撃リング（PixiJS有効時はGPUソフトリングへ委譲しフィルタのみ実行）
    this.shockRings = this.shockRings.filter((r) => now - r.born < r.dur);
    if (!usePixi) {
      for (const r of this.shockRings) {
        const p = (now - r.born) / r.dur;
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 10 * (1 - p);
        ctx.beginPath();
        ctx.arc(r.x, r.y, 16 + r.maxR * p, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 壁バウンド衝撃フラッシュ（PixiJS有効時はGPU光柱へ委譲）
    this.wallImpacts = this.wallImpacts.filter((wi) => now - wi.born < wi.dur);
    if (!usePixi) {
      for (const wi of this.wallImpacts) {
        const p = (now - wi.born) / wi.dur;
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.strokeStyle = '#ffe047';
        ctx.lineWidth = 12 * (1 - p);
        ctx.beginPath();
        ctx.moveTo(wi.x, wi.y - 110 - p * 40);
        ctx.lineTo(wi.x, wi.y + 110 + p * 40);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5 * (1 - p);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ガードブレイク破砕クリスタルシャード（ファセット光沢付き3Dガラス片！）
    this.shards = this.shards.filter((sh) => now - sh.born < sh.dur);
    for (const sh of this.shards) {
      const p = (now - sh.born) / sh.dur;
      sh.x += sh.vx;
      sh.y += sh.vy;
      sh.vy += 0.34;
      sh.rot += sh.vrot;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      const shg = ctx.createLinearGradient(0, -sh.sz * 0.65, 0, sh.sz * 0.55);
      shg.addColorStop(0, '#ffffff');
      shg.addColorStop(0.45, sh.color);
      shg.addColorStop(1, '#0284c7');
      ctx.fillStyle = shg;
      ctx.beginPath();
      ctx.moveTo(0, -sh.sz * 0.68);
      ctx.lineTo(sh.sz * 0.56, sh.sz * 0.12);
      ctx.lineTo(sh.sz * 0.22, sh.sz * 0.58);
      ctx.lineTo(-sh.sz * 0.48, sh.sz * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // ヒットフラッシュ（PixiJS有効時は縁なしソフトGPU爆発へ委譲し、配列クリーンアップのみ実行！）
    this.flashes = this.flashes.filter((fl) => now - fl.born < 290);
    if (!usePixi) {
      for (const fl of this.flashes) {
        const p = (now - fl.born) / 290;
        const popScale = p < 0.22 ? (0.52 + (p / 0.22) * 0.62) : (1.14 + (p - 0.22) * 0.26);
        const sz = fl.size * popScale;
        const alpha = p > 0.55 ? Math.max(0, (1 - p) / 0.45) : 1;
        const vfxKey =
          fl.style === 'parry' ? 'parry' :
          (fl.style === 'break' || fl.style === 'kick') ? 'kick' :
          (fl.style === 'sp' || fl.style === 'clash') ? 'sp' : 'punch';
        const vfxImg = this.vfxImgs?.[vfxKey];
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(fl.x, fl.y);
        if (fl.facing === -1 && vfxKey === 'kick') ctx.scale(-1, 1);
        if (fl.rot) ctx.rotate(fl.rot);
        if (vfxImg && vfxImg.complete && vfxImg.naturalWidth > 0) {
          ctx.drawImage(vfxImg, -sz * 0.5, -sz * 0.5, sz, sz);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = alpha * 0.48;
          ctx.drawImage(vfxImg, -sz * 0.54, -sz * 0.54, sz * 1.08, sz * 1.08);
        } else {
          ctx.fillStyle = fl.style === 'parry' ? '#38bdf8' : (fl.style === 'break' ? '#ff7b00' : '#ffe047');
          ctx.beginPath();
          ctx.arc(0, 0, sz * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // パーティクル
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.25;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - p * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ダメージ＆カウンターポップアップ
    this.popups = this.popups.filter((pop) => now - pop.born < pop.dur);
    for (const pop of this.popups) {
      const p = (now - pop.born) / pop.dur;
      const sc = p < 0.16 ? (0.55 + (p / 0.16) * 0.6) : (1.15 - (p - 0.16) * 0.22);
      ctx.save();
      ctx.globalAlpha = p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1;
      ctx.translate(pop.x, pop.y - p * 38);
      ctx.scale(sc, sc);
      ctx.font = '400 28px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 7;
      ctx.fillStyle = pop.color;
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }

    // セリフ＆スタンプ吹き出し（3D光沢ガラス吹き出し＋下向きポインターしっぽ！）
    const draw3DSpeechBubble = (bx, by, text, accentCol, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(230, Math.max(92, ctx.measureText(text).width + 30));
      const bh = 38;
      ctx.shadowColor = 'rgba(18, 10, 42, 0.32)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 3;
      const bg = ctx.createLinearGradient(0, -bh * 0.5, 0, bh * 0.5);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#eef6ff');
      ctx.fillStyle = bg;
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.roundRect(-tw * 0.5, -bh * 0.5, tw, bh, 19);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();
      // 吹き出し下向きしっぽ
      ctx.fillStyle = '#eef6ff';
      ctx.beginPath();
      ctx.moveTo(-7, bh * 0.5 - 2);
      ctx.lineTo(7, bh * 0.5 - 2);
      ctx.lineTo(0, bh * 0.5 + 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-7, bh * 0.5);
      ctx.lineTo(0, bh * 0.5 + 8);
      ctx.lineTo(7, bh * 0.5);
      ctx.stroke();
      ctx.fillStyle = '#180d36';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0.5, tw - 18);
      ctx.restore();
    };

    this.balloons = this.balloons.filter((b) => now - b.born < b.dur);
    for (const b of this.balloons) {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const target = b.owner === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(130, Math.min(WORLD_W - 130, target.x));
      const by = Math.max(106, target.y - FIGHTER_DRAW_SIZE * 0.56);
      draw3DSpeechBubble(bx, by, b.text, b.col, alpha);
    }

    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    for (const b of this.emoteBubbles) {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const target = b.actor === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(130, Math.min(WORLD_W - 130, target.x));
      const by = Math.max(104, target.y - FIGHTER_DRAW_SIZE * 0.62 - Math.min(18, p * 24));
      const col = b.actor === 'p1' ? '#0ea5e9' : '#f43f8e';
      draw3DSpeechBubble(bx, by, b.text, col, alpha);
    }

    ctx.restore();

    // 案①：見切りスロー発動中の淡い集中ビネット（視覚だけで「今カウンターのチャンス！」と伝わる！）
    if (this.slowMoActive && !this.spCutin && !this.finishZoom) {
      ctx.save();
      const vg = ctx.createRadialGradient(
        view.cssW * 0.5, view.cssH * 0.5, Math.min(view.cssW, view.cssH) * 0.30,
        view.cssW * 0.5, view.cssH * 0.5, Math.max(view.cssW, view.cssH) * 0.72
      );
      vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vg.addColorStop(1, 'rgba(18, 10, 48, 0.28)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, view.cssW, view.cssH);
      ctx.restore();
    }

    // 3. スクリーン座標系：統一3D商用HUD ＋ ROUND/K.O.カットイン ＋ SPカットイン
    //    PixiJS有効時は透過 overlayCanvas へ描画し GPU VFX の最上層（hudLayer）へ合成！
    const renderTopOverlays = (oCtx) => {
      this.drawArcadeHUD(oCtx, view, now);

      if (this.koBanner) {
        const el = now - this.koBanner.born;
        if (el < this.koBanner.dur) {
          const p = el / this.koBanner.dur;
          const sc = p < 0.14 ? EASINGS.easeOutBack(p / 0.14) : 1;
          const alpha = p > 0.84 ? Math.max(0, (1 - p) / 0.16) : 1;
          const centerY = Math.round(view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.36);
          oCtx.save();
          oCtx.globalAlpha = alpha;

          // v12.27 GAME 01/02 FINISH!! と完全統一した商用3D決着バナー（背景光帯＋3層メタリックK.O.!!＋3Dウィング勝者プレート！）
          const bandH = view.isCompact ? 96 : 128;
          const bandGrad = oCtx.createLinearGradient(0, centerY - bandH * 0.5, 0, centerY + bandH * 0.5);
          bandGrad.addColorStop(0, 'rgba(26, 12, 58, 0.58)');
          bandGrad.addColorStop(0.5, 'rgba(42, 16, 76, 0.68)');
          bandGrad.addColorStop(1, 'rgba(18, 8, 42, 0.62)');
          oCtx.fillStyle = bandGrad;
          oCtx.fillRect(0, centerY - bandH * 0.5, view.cssW, bandH);
          oCtx.strokeStyle = '#ffe066';
          oCtx.lineWidth = 3.5;
          oCtx.beginPath();
          oCtx.moveTo(0, centerY - bandH * 0.5); oCtx.lineTo(view.cssW, centerY - bandH * 0.5);
          oCtx.moveTo(0, centerY + bandH * 0.5); oCtx.lineTo(view.cssW, centerY + bandH * 0.5);
          oCtx.stroke();

          oCtx.translate(view.cssW * 0.5, centerY);
          oCtx.scale(sc, sc);
          const koFontSz = view.isCompact ? 62 : 92;
          oCtx.font = `900 ${koFontSz}px "Luckiest Guy", "RocknRoll One", sans-serif`;
          oCtx.textAlign = 'center';
          oCtx.textBaseline = 'middle';
          oCtx.lineJoin = 'round';
          // 3層メタリック立体文字（白外枠 → 濃紺内枠 → 金→オレンジ→コーラル3D縦グラデ！）
          oCtx.strokeStyle = '#ffffff';
          oCtx.lineWidth = view.isCompact ? 17 : 23;
          oCtx.strokeText(this.koBanner.text, 0, -2);
          oCtx.strokeStyle = '#180d36';
          oCtx.lineWidth = view.isCompact ? 10 : 14;
          oCtx.strokeText(this.koBanner.text, 0, -2);
          const koFill = oCtx.createLinearGradient(0, -koFontSz * 0.55, 0, koFontSz * 0.55);
          koFill.addColorStop(0, '#fff9b0');
          koFill.addColorStop(0.45, '#ffbe0b');
          koFill.addColorStop(1, '#ff3d68');
          oCtx.fillStyle = koFill;
          oCtx.fillText(this.koBanner.text, 0, -2);

          if (this.koBanner.winnerName) {
            const isP1Win = this.koBanner.winnerOwner === 'p1';
            const winTxt = `${this.koBanner.winnerName} WIN!!`;
            const downTxt = `${this.koBanner.loserName} K.O.!`;
            const fontSz = view.isCompact ? 17 : 23;
            const plateY = view.isCompact ? 50 : 72;
            oCtx.font = `400 ${fontSz}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
            const tw = Math.min(view.cssW - 40, Math.max(186, oCtx.measureText(winTxt).width + 52));
            const ph = view.isCompact ? 36 : 46;

            // 3D光沢チームカラー勝者プレート（GAME 01/02 HUDと完全統一！）
            oCtx.save();
            oCtx.shadowColor = 'rgba(14, 8, 36, 0.45)';
            oCtx.shadowBlur = 12;
            oCtx.shadowOffsetY = 4;
            const pg = oCtx.createLinearGradient(0, plateY - ph * 0.5, 0, plateY + ph * 0.5);
            if (isP1Win) {
              pg.addColorStop(0, '#56e6ff');
              pg.addColorStop(0.48, '#0ea5e9');
              pg.addColorStop(1, '#0369a1');
            } else {
              pg.addColorStop(0, '#ff7ec4');
              pg.addColorStop(0.48, '#f43f8e');
              pg.addColorStop(1, '#be125c');
            }
            oCtx.fillStyle = pg;
            oCtx.beginPath();
            oCtx.roundRect(-tw * 0.5, plateY - ph * 0.5, tw, ph, ph * 0.5);
            oCtx.fill();
            oCtx.shadowColor = 'transparent';
            oCtx.strokeStyle = '#180d36';
            oCtx.lineWidth = 4;
            oCtx.stroke();
            oCtx.strokeStyle = 'rgba(255, 224, 118, 0.90)';
            oCtx.lineWidth = 1.8;
            oCtx.beginPath();
            oCtx.roundRect(-tw * 0.5 + 2.5, plateY - ph * 0.5 + 2.5, tw - 5, ph - 5, ph * 0.5 - 2);
            oCtx.stroke();
            oCtx.restore();

            oCtx.fillStyle = '#ffffff';
            oCtx.strokeStyle = '#180d36';
            oCtx.lineWidth = 4.5;
            oCtx.strokeText(winTxt, 0, plateY + 1, tw - 24);
            oCtx.fillText(winTxt, 0, plateY + 1, tw - 24);

            oCtx.font = `900 ${view.isCompact ? 12.5 : 15}px "M PLUS Rounded 1c", sans-serif`;
            oCtx.fillStyle = '#ffccd5';
            oCtx.strokeStyle = '#180d36';
            oCtx.lineWidth = 4;
            oCtx.strokeText(downTxt, 0, plateY + ph * 0.5 + (view.isCompact ? 14 : 18));
            oCtx.fillText(downTxt, 0, plateY + ph * 0.5 + (view.isCompact ? 14 : 18));
          }
          oCtx.restore();
        } else {
          this.koBanner = null;
        }
      }

      if (this.roundCutin) {
        const el = now - this.roundCutin.born;
        if (el < this.roundCutin.dur) {
          const p = el / this.roundCutin.dur;
          const alpha = p < 0.18 ? p / 0.18 : (p > 0.74 ? Math.max(0, (1 - p) / 0.26) : 1);
          const bandY = Math.round(view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.44);
          oCtx.save();
          oCtx.globalAlpha = alpha;
          const bandGrad = oCtx.createLinearGradient(0, bandY - 36, 0, bandY + 36);
          bandGrad.addColorStop(0, 'rgba(34, 48, 118, 0.72)');
          bandGrad.addColorStop(0.5, 'rgba(20, 26, 74, 0.80)');
          bandGrad.addColorStop(1, 'rgba(14, 16, 52, 0.74)');
          oCtx.fillStyle = this._legacyRagdollRender ? 'rgba(20, 11, 46, 0.54)' : bandGrad;
          oCtx.fillRect(0, bandY - 36, view.cssW, 72);
          if (!this._legacyRagdollRender) {
            oCtx.strokeStyle = '#ffe066';
            oCtx.lineWidth = 3;
            oCtx.beginPath();
            oCtx.moveTo(0, bandY - 36); oCtx.lineTo(view.cssW, bandY - 36);
            oCtx.moveTo(0, bandY + 36); oCtx.lineTo(view.cssW, bandY + 36);
            oCtx.stroke();
          }
          const rfSz = view.isCompact ? 34 : 48;
          oCtx.font = `400 ${rfSz}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
          oCtx.textAlign = 'center';
          oCtx.textBaseline = 'middle';
          oCtx.lineJoin = 'round';
          oCtx.strokeStyle = '#ffffff';
          oCtx.lineWidth = view.isCompact ? 11 : 14;
          oCtx.strokeText(this.roundCutin.text, view.cssW * 0.5, bandY + 1);
          oCtx.strokeStyle = '#180d36';
          oCtx.lineWidth = view.isCompact ? 7 : 9;
          oCtx.strokeText(this.roundCutin.text, view.cssW * 0.5, bandY + 1);
          const rg = oCtx.createLinearGradient(0, bandY - rfSz * 0.5, 0, bandY + rfSz * 0.5);
          rg.addColorStop(0, '#fff9b0');
          rg.addColorStop(0.5, '#ffd43b');
          rg.addColorStop(1, '#ff7b00');
          oCtx.fillStyle = rg;
          oCtx.fillText(this.roundCutin.text, view.cssW * 0.5, bandY + 1);
          oCtx.restore();
        } else {
          this.roundCutin = null;
        }
      }

      if (this.spCutin) {
        this.drawSpCutinOverlay(oCtx, view, now);
      }
    };

    if (usePixi) {
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      const oCvs = this.overlayCanvas;
      const oCtx = this.overlayCtx;
      if (oCvs.width !== cw || oCvs.height !== ch) {
        oCvs.width = cw;
        oCvs.height = ch;
      }
      oCtx.setTransform(1, 0, 0, 1, 0, 0);
      oCtx.clearRect(0, 0, cw, ch);
      oCtx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      oCtx.save();
      oCtx.imageSmoothingEnabled = true;
      oCtx.imageSmoothingQuality = 'high';
      oCtx.lineJoin = 'round';
      oCtx.lineCap = 'round';
      oCtx.miterLimit = 2;
      renderTopOverlays(oCtx);
      oCtx.restore();

      const invDpr = 1 / Math.max(1, view.dpr);
      this.pixiHost.syncSize(view.cssW, view.cssH, view.dpr);
      if (this.pixiHost.beginFrame(now)) {
        const baseSp = this.pixiHost.syncCanvasBridge('baseStage', this.canvas, this.pixiHost.layers.bgLayer, 0);
        if (baseSp) baseSp.scale.set(invDpr, invDpr);

        syncRagdollPixiCamera(this.pixiHost, view, { zoomFactor, zoomFocusX, zoomFocusY }, camSample);
        renderRagdollPixiVfx(this.pixiHost, this, view, now);

        const hudSp = this.pixiHost.syncCanvasBridge('topOverlay', this.overlayCanvas, this.pixiHost.layers.hudLayer, 0);
        if (hudSp) hudSp.scale.set(invDpr, invDpr);

        this.pixiHost.endAndRender();
      }
    } else {
      renderTopOverlays(ctx);
      battleShaderFX.renderFrom2D(this.canvas, now);
    }
  }

  getRenderCanvas() {
    return this.pixiHost?.getOutputCanvas() || this.canvas;
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    this.pixiHost?.destroy();
    this.pixiHost = null;
    this.overlayCanvas = null;
    this.overlayCtx = null;
    this._rimCanvas = null;
    this._rimCtx = null;
    if (this.canvas?.style) this.canvas.style.opacity = '1';
    try {
      if (typeof document !== 'undefined' && document.body?.style) {
        document.body.style.removeProperty('--rag-hud-bottom');
      }
    } catch (_) {}
    this.timers?.clearAll();
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
