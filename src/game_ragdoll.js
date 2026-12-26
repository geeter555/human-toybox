/**
 * GAME 03: タイマンボコスカ乱闘（v9.0 横画面1本道・リアルタイム3すくみ＆4タイプ別格闘大乱闘！）
 *
 * - アイテムなし・完全タイマン読み合い勝負（BGM常に一定テンポ 1.0x）
 * - 操作は3ボタン（殴る／蹴る／ガード）＋ タイプ別SP必殺技だけ！
 * - 3すくみ：
 *     殴る（最速ストレート） ＞ 蹴る（大振り飛び蹴りを割り込み潰し！）
 *     蹴る（飛び蹴り）       ＞ ガード（クロスガードを一撃ガードブレイク＆大吹っ飛び！）
 *     ガード（クロスガード） ＞ 殴る（キィン!! ジャストカウンター＆SP大幅チャージ！）
 * - 4タイプ別パッシブ特性 ＆ タイプ別SP必殺技（SP 100%・無敵＆ガード貫通）：
 *     POWER ：攻撃＆吹っ飛び+18%・ガード破壊強化 ／ SP「ギガインパクト正拳突き」
 *     WEIGHT：被弾吹っ飛び-22%・ガード持続＆反撃強化 ／ SP「どすこいアースクエイク」（＋6秒スーパーアーマー）
 *     SPEED ：殴る・蹴りの発生最速（-25ms）＆硬直短縮 ／ SP「音速メテオラッシュ」（4連乱打＋SP25%還元）
 *     ROLL  ：SPゲージ増加+30%・カウンターSP爆増 ／ SP「大回転サイクロン投げ」（空中大回転→最寄り崖外へ投げ！）
 */

import {
  playSE,
  playComboChime,
  playComicFoley,
  setBgmIntensity,
  announceAction,
  getAppSettings
} from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { ensureFighterPoseRig, drawHybridActionFighter } from './pose_rig.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog } from './game_core.js';

export const RAGDOLL_SP_TYPES = {
  power: {
    key: 'power',
    statLabel: 'POWER',
    name: 'ギガインパクト正拳突き',
    short: '正拳突き',
    color: '#ff2d55',
    bandGrad: ['#ff1e42', '#ff7b00', '#ffe047'],
    passiveTitle: '剛腕フィニッシャー',
    passiveDesc: '殴る・蹴りの威力＆吹っ飛び+18%、ガード破壊さらに強化！',
    spDesc: '全タイプ最強の吹っ飛び力で一直線にぶっ飛ばす一撃必殺！'
  },
  weight: {
    key: 'weight',
    statLabel: 'WEIGHT',
    name: 'どすこいアースクエイク',
    short: '地震ダイブ',
    color: '#22c55e',
    bandGrad: ['#16a34a', '#4ade80', '#ffe047'],
    passiveTitle: '不動の鉄壁ボディ',
    passiveDesc: '被弾吹っ飛び-22%、ガード持続UP＆カウンター反撃強化！',
    spDesc: 'リング全体衝撃波ダイブ＋6秒間の金剛スーパーアーマー発動！'
  },
  speed: {
    key: 'speed',
    statLabel: 'SPEED',
    name: '音速メテオラッシュ',
    short: '音速連打',
    color: '#00b4ff',
    bandGrad: ['#0284c7', '#38bdf8', '#e0f2fe'],
    passiveTitle: '神速インファイター',
    passiveDesc: '殴る・蹴りの発生-25ms最速＆硬直短縮で割り込み最強！',
    spDesc: '超高速4連コンボ乱打→打ち上げアッパー＆SP25%還元！'
  },
  roll: {
    key: 'roll',
    statLabel: 'ROLL',
    name: '大回転サイクロン投げ',
    short: 'サイクロン投げ',
    color: '#a855f7',
    bandGrad: ['#7e22ce', '#c084fc', '#ffe047'],
    passiveTitle: '超回転ゲージマスター',
    passiveDesc: 'SPゲージ増加+30%＆カウンター時SP爆増で必殺回転率No.1！',
    spDesc: '相手を掴んで空中グルグル大回転→最も近い崖外へ豪快投げ！'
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
const CENTER_X = WORLD_W * 0.5; // 500
const FLOOR_Y = 356;
const FLOOR_H = 36;
const FIGHTER_DRAW_SIZE = 152;
const FIXED_DT = 1000 / 60;

// ステージ幅（標準720 / ツルツル氷720 / 狭小リング540）
function getStageFloorWidth(stageMode) {
  if (stageMode === 'narrow') return 540;
  return 720;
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
    this.activeThrow = null;
    this.activeRush = null;

    this.targetWins = Math.max(1, Math.min(3, Number(opts.ragdollTargetWins) || 2));
    const st = opts.ragdollStage;
    this.stageMode = (st === 'narrow' || st === 'ice') ? st : 'standard';
    this.floorW = getStageFloorWidth(this.stageMode);

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.currentRound = 1;
    this.readyLocked = true;
    this.finished = false;
    this.roundPauseUntil = 0;
    this.hitStopUntil = 0;
    this.roundCutin = null;
    this.spCutin = null;
    this.koBlast = null;
    this.activeThrow = null;
    this.activeRush = null;
    this.finishZoom = null;

    this.camShake = new TraumaCamera({ maxPx: 22, maxRot: 0.014, decayPerSec: 2.3 });
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('ragdoll', Number(opts.matchSeed) || 0);

    this.statsCounters = {
      p1: { hits: 0, counters: 0, guardBreaks: 0, spHits: 0 },
      p2: { hits: 0, counters: 0, guardBreaks: 0, spHits: 0 }
    };

    this.balloons = [];
    this.emoteBubbles = [];
    this.popups = [];
    this.flashes = [];
    this.shockRings = [];
    this.particles = [];
    this.trails = [];

    this.roundTimer = null;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;
    this.aiNextThinkAt = 0;
    this._lastSpNotifyKey = '';

    this.bgImg = new Image();
    this.bgImg.src = '/assets/ui/stage_ragdoll.jpg';
    this.hitFlashImg = new Image();
    this.hitFlashImg.src = '/assets/ui/vfx_impact_sheet.png';

    this.p1 = this.createFighterState('p1', p1Fighter, CENTER_X - 115, 1);
    this.p2 = this.createFighterState('p2', p2Fighter, CENTER_X + 115, -1);

    // 1枚写真からのリアルタイム2D骨格リグをバックグラウンドで自動準備（未完了・非人型でも完全動作）
    ensureFighterPoseRig(p1Fighter).catch(() => {});
    ensureFighterPoseRig(p2Fighter).catch(() => {});

    // BGMは常に一定テンポ（1.0x）で安定再生！
    setBgmIntensity('normal');
    this.notifySpUI();
  }

  createFighterState(owner, fighter, x, facing) {
    const typeProfile = getRagdollSpProfile(fighter);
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
      damage: 0,
      dmgPopAt: 0,
      spGauge: 0,
      armorUntil: 0,
      hurtUntil: 0,
      stunUntil: 0,
      comboCount: 0,
      lastHitAt: 0,
      // リアルタイムアクション状態機
      // action: null | { kind: 'punch'|'kick'|'guard'|'sp', startAt, startupMs, activeMs, recoveryMs, hitResolved, counterTriggered }
      action: null,
      cooldownUntil: 0
    };
  }

  notifySpUI() {
    const my = this.myKey === 'p1' ? this.p1 : this.p2;
    const p1Sp = Math.round(this.p1?.spGauge || 0);
    const p2Sp = Math.round(this.p2?.spGauge || 0);
    const ready = Boolean(
      !this.readyLocked &&
      !this.finished &&
      !this.spCutin &&
      !this.activeThrow &&
      !this.activeRush &&
      performance.now() >= (this.roundPauseUntil || 0) &&
      (my?.spGauge || 0) >= 100
    );
    const key = `${p1Sp}_${p2Sp}_${ready ? 1 : 0}_${my?.typeKey || ''}`;
    if (key === this._lastSpNotifyKey) return;
    this._lastSpNotifyKey = key;
    this.callbacks.onRagdollSpState?.({
      p1Sp,
      p2Sp,
      mySp: Math.round(my?.spGauge || 0),
      ready,
      spProfile: my?.typeProfile || RAGDOLL_SP_TYPES.power
    });
  }

  addSpGauge(f, amount) {
    if (!f || amount <= 0) return;
    const rollPassive = f.typeKey === 'roll' ? 1.30 : 1.0;
    const rollStat = 1 + ((f.fighter?.stats?.spin || 60) - 60) * 0.003;
    const prev = f.spGauge || 0;
    f.spGauge = Math.min(100, prev + amount * rollPassive * rollStat);
    if (prev < 100 && f.spGauge >= 100) {
      playSE('confirm_big', 0.9);
      this.shockRings.push({ x: f.x, y: f.y, maxR: 120, color: f.typeProfile?.color || '#ffe047', born: performance.now(), dur: 380 });
      this.addPopup('SP MAX!!', f.x, f.y - 76, f.typeProfile?.color || '#ffe047');
    }
    this.notifySpUI();
  }

  getActionTimings(actor, kind) {
    const spd = actor.fighter?.stats?.speed || 60;
    const spdFast = ((spd - 60) / 40) * 24;
    const isSpeedType = actor.typeKey === 'speed';
    const isWeightType = actor.typeKey === 'weight';
    const typeStartupBonus = isSpeedType ? 25 : 0;
    const typeRecoveryBonus = isSpeedType ? 30 : 0;
    if (kind === 'punch') {
      return {
        startupMs: Math.round(Math.max(125, Math.min(230, 195 - spdFast - typeStartupBonus))),
        activeMs: 165,
        recoveryMs: Math.max(95, 145 - typeRecoveryBonus)
      };
    }
    if (kind === 'kick') {
      return {
        startupMs: Math.round(Math.max(265, Math.min(395, 355 - spdFast - typeStartupBonus))),
        activeMs: 195,
        recoveryMs: Math.max(150, 210 - typeRecoveryBonus)
      };
    }
    if (kind === 'guard') {
      return {
        startupMs: 0,
        activeMs: isWeightType ? 680 : 560,
        recoveryMs: isWeightType ? 195 : 220
      };
    }
    // sp: タイプ別必殺技！
    return {
      startupMs: 140,
      activeMs: 280,
      recoveryMs: 230
    };
  }

  canStartAction(actor, now, kind) {
    if (!actor || this.readyLocked || this.finished || this.spCutin || this.finishZoom || this.activeThrow || this.activeRush) return false;
    if (now < this.roundPauseUntil) return false;
    // すでにリング外へ落下中のキャラは技を出せない
    if (!actor.grounded && actor.y > FLOOR_Y - 12) return false;
    if (now < actor.stunUntil) return false;
    if (kind === 'sp') {
      if ((actor.spGauge || 0) < 100) return false;
      // SP必殺はガード中・硬直キャンセルでも即発動可能（切り札！）
      return true;
    }
    if (actor.action) return false;
    if (now < actor.cooldownUntil) return false;
    return true;
  }

  triggerAction(targetKey, kind, now = performance.now()) {
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    const foe = targetKey === 'p1' ? this.p2 : this.p1;
    if (!this.canStartAction(actor, now, kind)) return false;

    // 相手方向へ向きを揃える
    if (Math.abs(foe.x - actor.x) > 4) {
      actor.facing = foe.x >= actor.x ? 1 : -1;
    }

    if (kind === 'sp') {
      actor.spGauge = 0;
      actor.action = null;
      this.notifySpUI();
      this.spCutin = {
        actor,
        actorKey: targetKey,
        startAt: now,
        dur: 500
      };
      playComicFoley('sp_cutin', 0.96);
      announceAction('sp_launch', '必殺スマッシュ発射ァ！', { minGapMs: 300 });
      this.commandLog.record('SP', targetKey, {});
      return true;
    }

    const timings = this.getActionTimings(actor, kind);
    actor.action = {
      kind,
      startAt: now,
      ...timings,
      hitResolved: false,
      counterTriggered: false
    };

    if (kind === 'punch') {
      playSE('cursor', 0.72);
    } else if (kind === 'kick') {
      playSE('pop', 0.85);
    } else if (kind === 'guard') {
      playSE('glue', 0.65);
    }
    this.commandLog.record(kind.toUpperCase(), targetKey, {});
    return true;
  }

  // 外部UI・キーボード・オンライン通信からの統一操作API
  sendAndAct(kind) {
    const ok = this.triggerAction(this.myKey, kind);
    if (ok && this.isOnline) {
      this.net.send({ kind: 'rag_act', actor: this.myKey, act: kind });
    }
  }

  actionPunch() { this.sendAndAct('punch'); }
  actionKick() { this.sendAndAct('kick'); }
  actionGuard() { this.sendAndAct('guard'); }
  actionSp() { this.sendAndAct('sp'); }

  // 旧APIとの互換（残存バインドがあっても安全動作）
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
    if (data.kind === 'rag_act') this.triggerAction(data.actor, data.act);
    if (data.kind === 'emote') this.triggerEmote(data.actor, data.icon, data.text, true);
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

  spawnBurst(x, y, color, count = 12) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.8 + Math.random() * 7.2;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.5,
        r: 4 + Math.random() * 4.5,
        color,
        born: now,
        dur: 380 + Math.random() * 200
      });
    }
  }

  addPopup(text, x, y, color = '#ffe047') {
    this.popups.push({
      text,
      x: Math.max(95, Math.min(WORLD_W - 95, x)),
      y: Math.max(95, Math.min(WORLD_H - 45, y)),
      color,
      born: performance.now(),
      dur: 860
    });
  }

  getActionPhase(f, now) {
    const a = f?.action;
    if (!a) return { phase: 'none', progress: 0 };
    const el = now - a.startAt;
    if (el < a.startupMs) {
      return { phase: 'startup', progress: a.startupMs > 0 ? Math.max(0, el / a.startupMs) : 1 };
    }
    if (el < a.startupMs + a.activeMs) {
      return { phase: 'active', progress: Math.max(0, (el - a.startupMs) / Math.max(1, a.activeMs)) };
    }
    if (el < a.startupMs + a.activeMs + a.recoveryMs) {
      return { phase: 'recovery', progress: Math.max(0, (el - a.startupMs - a.activeMs) / Math.max(1, a.recoveryMs)) };
    }
    return { phase: 'done', progress: 1 };
  }

  /**
   * 3すくみ＆SP必殺のリアルタイム接触・勝敗解決！
   */
  resolveCombatStep(now) {
    // 両者のアクション終了チェック
    for (const f of [this.p1, this.p2]) {
      if (f.action) {
        const ph = this.getActionPhase(f, now);
        if (ph.phase === 'done') {
          f.action = null;
          f.cooldownUntil = now + 50;
        }
      }
    }

    const a1 = this.p1.action;
    const a2 = this.p2.action;
    const p1Ph = this.getActionPhase(this.p1, now);
    const p2Ph = this.getActionPhase(this.p2, now);
    const dist = Math.abs(this.p2.x - this.p1.x);

    // 1) 同じ攻撃同士（殴りvs殴り／蹴りvs蹴り）が同時アクティブ → 相殺クラッシュ!!
    const p1AtkReady = a1 && !a1.hitResolved && p1Ph.phase === 'active' && (a1.kind === 'punch' || a1.kind === 'kick' || a1.kind === 'sp');
    const p2AtkReady = a2 && !a2.hitResolved && p2Ph.phase === 'active' && (a2.kind === 'punch' || a2.kind === 'kick' || a2.kind === 'sp');

    if (p1AtkReady && p2AtkReady && a1.kind === a2.kind && dist <= 235) {
      a1.hitResolved = true;
      a2.hitResolved = true;
      const mx = (this.p1.x + this.p2.x) * 0.5;
      const my = (this.p1.y + this.p2.y) * 0.5 - 12;
      const pushDir = this.p2.x >= this.p1.x ? 1 : -1;
      this.p1.vx = -pushDir * 10.5;
      this.p2.vx = pushDir * 10.5;
      this.addSpGauge(this.p1, 14);
      this.addSpGauge(this.p2, 14);
      this.hitStopUntil = now + 150;
      this.camShake?.add(0.75, 0, -1, 12);
      playSE('hit_heavy', 0.96);
      this.flashes.push({ x: mx, y: my, born: now, size: 210 });
      this.shockRings.push({ x: mx, y: my, maxR: 135, color: '#ffe047', born: now, dur: 340 });
      this.spawnBurst(mx, my, '#ffe047', 22);
      this.addPopup('相殺クラッシュ!!', mx, my - 36, '#ffe047');
      battleShaderFX.triggerShockwave({ normX: mx / WORLD_W, normY: my / WORLD_H, strength: 0.95, chroma: 1.0, rainbow: 0.8, durationMs: 380 });
      announceAction('clash_cancel', 'ウォォォ！\n正面衝突で相殺クラッシュだァ！', { minGapMs: 500 });
      return;
    }

    // 2) 各攻撃側の命中判定（SPは最優先、次に殴りの割り込み、次に蹴り）
    const order = [];
    if (p1AtkReady) order.push([this.p1, this.p2, a1, p2Ph]);
    if (p2AtkReady) order.push([this.p2, this.p1, a2, p1Ph]);
    order.sort((x, y) => {
      const rank = (k) => (k === 'sp' ? 3 : (k === 'punch' ? 2 : 1));
      return rank(y[2].kind) - rank(x[2].kind);
    });

    for (const [atk, def, atkAct, defPh] of order) {
      if (atkAct.hitResolved || this.finished) continue;
      const curDist = Math.abs(def.x - atk.x);
      const spReach = atk.typeKey === 'weight' ? 420 : (atk.typeKey === 'speed' ? 380 : 340);
      const reach = atkAct.kind === 'sp' ? spReach : (atkAct.kind === 'kick' ? 225 : 205);
      if (curDist > reach) {
        // WEIGHT必殺「どすこいアースクエイク」は離れていても着地衝撃でスーパーアーマー発動！
        if (atkAct.kind === 'sp' && atk.typeKey === 'weight') {
          atkAct.hitResolved = true;
          this.activateWeightArmor(atk, now);
        }
        continue;
      }

      atkAct.hitResolved = true;
      const defAct = def.action;
      const defGuarding = Boolean(defAct && defAct.kind === 'guard' && defPh.phase === 'active');
      const defKickWindup = Boolean(defAct && defAct.kind === 'kick' && defPh.phase === 'startup');

      // --- パターンA：殴り vs ガード → 真顔カウンター炸裂!! ---
      if (atkAct.kind === 'punch' && defGuarding) {
        defAct.counterTriggered = true;
        this.statsCounters[def.owner].counters++;
        const dir = atk.x >= def.x ? 1 : -1;
        const isDefWeight = def.typeKey === 'weight';
        const isDefRoll = def.typeKey === 'roll';
        const counterDmg = isDefWeight ? 13 : 10;
        atk.damage = Math.min(300, atk.damage + counterDmg);
        atk.dmgPopAt = now;
        atk.hurtUntil = now + 720;
        atk.stunUntil = now + 380;
        atk.action = null;
        const armorMult = now < (atk.armorUntil || 0) ? 0.45 : 1.0;
        const kb = (7.2 + atk.damage * 0.085) * (isDefWeight ? 1.25 : 1.0) * (this.stageMode === 'ice' ? 1.24 : 1.0) * armorMult;
        atk.vx = dir * kb;
        atk.vy = -5.4 * armorMult;
        atk.angVel = dir * 0.28 * armorMult;
        this.addSpGauge(def, isDefRoll ? 34 : 26);
        this.addSpGauge(atk, 6);
        this.hitStopUntil = now + 115;
        this.camShake?.add(0.62, dir, -0.3, 10);
        playSE('confirm_big', 0.98);
        playSE('bumper', 0.85);
        const mx = (atk.x + def.x) * 0.5;
        const my = (atk.y + def.y) * 0.5 - 10;
        this.shockRings.push({ x: def.x + def.facing * 26, y: def.y - 10, maxR: 135, color: '#38bdf8', born: now, dur: 360 });
        this.spawnBurst(mx, my, '#38bdf8', 18);
        this.addPopup('真顔カウンター!!', mx, my - 40, '#38bdf8');
        this.triggerQuipBalloon(def, 'attack', now);
        continue;
      }

      // --- パターンB：蹴り vs ガード → ガードブレイク大吹っ飛び!! ---
      if (atkAct.kind === 'kick' && defGuarding) {
        this.statsCounters[atk.owner].guardBreaks++;
        this.applyDirectHit(atk, def, 'guard_break', now);
        continue;
      }

      // --- パターンC：殴り vs 蹴りのタメ中 → 割り込み潰しヒット!! ---
      if (atkAct.kind === 'punch' && defKickWindup) {
        this.applyDirectHit(atk, def, 'interrupt', now);
        continue;
      }

      // --- パターンD：タイプ別SP必殺技（3すくみ無視＆無敵＆ガード貫通！） ---
      if (atkAct.kind === 'sp') {
        this.statsCounters[atk.owner].spHits++;
        this.executeTypeSpHit(atk, def, now);
        continue;
      }

      // --- パターンE：通常命中（殴り／蹴り） ---
      this.applyDirectHit(atk, def, atkAct.kind, now);
    }
  }

  activateWeightArmor(actor, now) {
    actor.armorUntil = now + 6000;
    this.shockRings.push({ x: actor.x, y: FLOOR_Y - 12, maxR: 210, color: '#22c55e', born: now, dur: 460 });
    this.spawnBurst(actor.x, FLOOR_Y - 14, '#4ade80', 22);
    this.addPopup('金剛アーマー発動!!', actor.x, actor.y - 84, '#4ade80');
  }

  executeTypeSpHit(attacker, victim, now) {
    const tk = attacker.typeKey;
    if (tk === 'weight') {
      // どすこいアースクエイク：衝撃波ダイブ＋6秒スーパーアーマー！
      this.activateWeightArmor(attacker, now);
      this.applyDirectHit(attacker, victim, 'sp_weight', now);
      return;
    }
    if (tk === 'speed') {
      // 音速メテオラッシュ：高速4連打コンボ→打ち上げアッパー＋SP25%還元！
      const dir = victim.x >= attacker.x ? 1 : -1;
      attacker.x = victim.x - dir * 74;
      attacker.vx = 0;
      victim.vx = 0;
      victim.vy = 0;
      victim.action = null;
      victim.stunUntil = now + 520;
      victim.hurtUntil = now + 900;
      this.activeRush = {
        attacker,
        victim,
        dir,
        startAt: now,
        hitsDone: 0,
        totalHits: 3,
        nextHitAt: now
      };
      return;
    }
    if (tk === 'roll') {
      // 大回転サイクロン投げ：相手を掴んで空中グルグル大回転→最寄り崖外へ豪快投げ！
      victim.action = null;
      victim.vx = 0;
      victim.vy = 0;
      attacker.vx = 0;
      attacker.vy = 0;
      this.activeThrow = {
        attacker,
        victim,
        startAt: now,
        dur: 720,
        lastTickAt: now
      };
      playSE('confirm_big', 0.95);
      this.addPopup('大回転サイクロン!!', attacker.x, attacker.y - 78, '#c084fc');
      return;
    }
    // power: ギガインパクト正拳突き（全タイプ最強の一撃必殺！）
    this.applyDirectHit(attacker, victim, 'sp_power', now);
  }

  updateActiveSpSequences(now) {
    // 1) SPEED「音速メテオラッシュ」高速連打シーケンス
    if (this.activeRush) {
      const r = this.activeRush;
      if (this.finished) {
        this.activeRush = null;
      } else if (now >= r.nextHitAt) {
        if (r.hitsDone < r.totalHits) {
          r.hitsDone++;
          r.nextHitAt = now + 92;
          const microDmg = 8;
          r.victim.damage = Math.min(300, r.victim.damage + microDmg);
          r.victim.dmgPopAt = now;
          r.victim.hurtUntil = now + 680;
          r.victim.stunUntil = now + 380;
          r.victim.y = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45 - r.hitsDone * 9;
          r.attacker.x = r.victim.x + (r.hitsDone % 2 === 0 ? -74 : 74);
          r.attacker.facing = r.victim.x >= r.attacker.x ? 1 : -1;
          playSE('hit', 0.9);
          playComboChime(r.hitsDone + 1, 0.56);
          this.flashes.push({ x: r.victim.x, y: r.victim.y - 8, born: now, size: 155 });
          this.spawnBurst(r.victim.x, r.victim.y - 8, '#38bdf8', 12);
          this.addPopup(`${r.hitsDone}HIT!! +${microDmg}%`, r.victim.x, r.victim.y - 52, '#38bdf8');
          this.camShake?.add(0.45, r.dir, -0.25, 8);
        } else {
          // 〆のメテオアッパー＋SP25%還元！
          this.activeRush = null;
          r.attacker.facing = r.dir;
          this.addSpGauge(r.attacker, 25);
          this.applyDirectHit(r.attacker, r.victim, 'sp_speed', now);
        }
      }
    }

    // 2) ROLL「大回転サイクロン投げ」空中旋回→最寄り崖外へ投げ！
    if (this.activeThrow) {
      const th = this.activeThrow;
      if (this.finished) {
        this.activeThrow = null;
      } else {
        const el = now - th.startAt;
        const p = Math.min(1, el / th.dur);
        const spinAng = p * Math.PI * 6; // 3回転！
        const orbitR = 76;
        th.victim.x = th.attacker.x + Math.cos(spinAng) * orbitR;
        th.victim.y = th.attacker.y - 24 + Math.sin(spinAng) * 26;
        th.victim.angle = spinAng * 1.4;
        th.victim.hurtUntil = now + 400;
        th.attacker.angle = Math.sin(spinAng) * 0.22;
        if (now - th.lastTickAt >= 130) {
          th.lastTickAt = now;
          playSE('cursor', 0.82);
          this.spawnBurst(th.victim.x, th.victim.y, '#c084fc', 6);
        }
        if (p >= 1) {
          this.activeThrow = null;
          th.attacker.angle = 0;
          // 最も近い崖外方向へ豪快に投げ飛ばす！
          const edgeDir = th.attacker.x >= CENTER_X ? 1 : -1;
          th.attacker.facing = edgeDir;
          th.victim.x = th.attacker.x + edgeDir * 68;
          th.victim.y = th.attacker.y - 16;
          this.applyDirectHit(th.attacker, th.victim, 'sp_roll', now, edgeDir);
        }
      }
    }
  }

  applyDirectHit(attacker, victim, hitType, now, forcedDir = null) {
    const isSp = hitType === 'sp' || hitType.startsWith('sp_');
    const isSpPower = hitType === 'sp_power';
    const isSpWeight = hitType === 'sp_weight';
    const isSpSpeed = hitType === 'sp_speed';
    const isSpRoll = hitType === 'sp_roll';
    const isGuardBreak = hitType === 'guard_break';
    const isInterrupt = hitType === 'interrupt';
    const isKick = hitType === 'kick' || isGuardBreak;
    const isAtkPower = attacker.typeKey === 'power';
    const isDefWeight = victim.typeKey === 'weight';
    const defHasArmor = now < (victim.armorUntil || 0);

    this.statsCounters[attacker.owner].hits++;

    if (now - victim.lastHitAt < 2200) {
      attacker.comboCount = Math.min(9, (attacker.comboCount || 0) + 1);
      if (attacker.comboCount >= 2) playComboChime(attacker.comboCount, 0.52);
    } else {
      attacker.comboCount = 1;
    }
    victim.lastHitAt = now;

    const atkPow = attacker.fighter?.stats?.power || 60;
    const defWgt = victim.fighter?.stats?.weight || 60;

    let baseDmg = 13;
    if (isSpPower) baseDmg = 38;
    else if (isSpRoll) baseDmg = 34;
    else if (isSpWeight) baseDmg = 30;
    else if (isSpSpeed) baseDmg = 18; // 直前の3連打+24%と合算で約42%+
    else if (isSp) baseDmg = 34;
    else if (isGuardBreak) baseDmg = 24;
    else if (isKick) baseDmg = 17;
    else if (isInterrupt) baseDmg = 17;

    // POWERタイプ特性：通常攻撃＆ガード破壊のダメージ+18%！
    const powerDmgMult = (!isSp && isAtkPower) ? 1.18 : 1.0;
    const dmgGain = Math.round((baseDmg + (atkPow / 100) * (isSp ? 12 : 7)) * powerDmgMult);
    victim.damage = Math.min(300, victim.damage + dmgGain);
    victim.dmgPopAt = now;
    const stunFactor = defHasArmor ? 0.45 : 1.0;
    victim.hurtUntil = now + Math.round((isSp ? 1350 : (isGuardBreak ? 1100 : 820)) * (defHasArmor ? 0.65 : 1.0));
    victim.stunUntil = now + Math.round((isSp ? 680 : (isGuardBreak ? 560 : 280)) * stunFactor);
    victim.action = null;

    // スマブラ黄金バランス ＋ 4タイプ特性反映！
    const weightResist = Math.max(0.72, 1.16 - (defWgt / 100) * 0.36) * (isDefWeight ? 0.78 : 1.0);
    const armorResist = defHasArmor ? 0.45 : 1.0;
    const powerKbMult = (!isSp && isAtkPower) ? (isGuardBreak ? 1.30 : 1.18) : 1.0;
    const iceMult = this.stageMode === 'ice' ? 1.24 : 1.0;
    let baseKb = 5.4;
    let dmgScale = 0.088;
    if (isSpPower) { baseKb = 16.0; dmgScale = 0.160; }
    else if (isSpRoll) { baseKb = 14.8; dmgScale = 0.145; }
    else if (isSpWeight) { baseKb = 12.2; dmgScale = 0.130; }
    else if (isSpSpeed) { baseKb = 12.6; dmgScale = 0.132; }
    else if (isSp) { baseKb = 13.8; dmgScale = 0.145; }
    else if (isGuardBreak) { baseKb = 10.2; dmgScale = 0.125; }
    else if (isKick) { baseKb = 7.4; dmgScale = 0.105; }
    else if (isInterrupt) { baseKb = 7.2; dmgScale = 0.095; }

    const dir = forcedDir !== null ? forcedDir : (victim.x >= attacker.x ? 1 : -1);
    const kbVx = (baseKb + victim.damage * dmgScale) * weightResist * armorResist * powerKbMult * iceMult;
    const kbVy = -Math.min(15.2, (isSpSpeed ? 5.2 : 3.6) + kbVx * (isSpSpeed ? 0.50 : 0.42));
    victim.vx = dir * kbVx;
    victim.vy = kbVy;
    victim.grounded = false;
    victim.angVel = dir * Math.min(0.52, 0.18 + kbVx * 0.015);

    this.addSpGauge(attacker, isSp ? 0 : (isGuardBreak ? 20 : 12));
    this.addSpGauge(victim, Math.round(dmgGain * 0.85));

    const mx = (attacker.x + victim.x) * 0.5;
    const my = (attacker.y + victim.y) * 0.5 - 10;

    // 場外KO確定予測（スマブラ式フィニッシュズーム発動判定！）
    const isLethal = this.predictRagdollKO(victim, victim.vx, victim.vy);
    const doZoom = isLethal && (!this.finishZoom || now - this.finishZoom.startAt > 1600);

    playSE(
      isSp || isGuardBreak || isKick ? 'hit_heavy' : 'hit',
      doZoom ? 0.55 : 1.0
    );

    const spColor = attacker.typeProfile?.color || '#ffe047';
    if (doZoom) {
      this.finishZoom = {
        x: mx,
        y: my,
        impactAng: Math.atan2(kbVy, dir * kbVx),
        startAt: now,
        zoomInMs: 100,
        freezeMs: 560,
        releaseMs: 320,
        dur: 980,
        accentCol: isSp ? spColor : '#ff2442'
      };
      this.hitStopUntil = now + 660;
      playComicFoley('finish_zoom', 1.0);
      announceAction('finish_blow', '渾身のフィニッシュブロー!!', { minGapMs: 300 });
    } else {
      this.hitStopUntil = now + (isSp ? 160 : (isGuardBreak ? 125 : (isKick ? 75 : 55)));
      if (isSp) {
        announceAction('sp_hit', `${attacker.typeProfile?.name || '必殺技'} 炸裂!!`, { minGapMs: 350 });
      } else if (isGuardBreak) {
        announceAction('harisen_hit', 'ガード粉砕!! 強烈な飛び蹴り炸裂！', { minGapMs: 650 });
      }
    }

    this.camShake?.add(isSp || doZoom ? 0.92 : (isGuardBreak ? 0.72 : 0.45), dir, -0.35, isSp ? 16 : 10);
    this.flashes.push({ x: mx, y: my, born: now, size: isSp ? 260 : (isGuardBreak ? 195 : 148) });
    this.spawnBurst(mx, my, isSp ? spColor : (isGuardBreak ? '#ff6a00' : '#ff2d78'), isSp ? 28 : 14);
    if (isSp || isGuardBreak || doZoom) {
      this.shockRings.push({ x: mx, y: my, maxR: isSp ? 190 : 130, color: isSp ? spColor : '#ff6a00', born: now, dur: 380 });
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, mx / WORLD_W)),
        normY: Math.max(0.1, Math.min(0.9, my / WORLD_H)),
        strength: isSp || doZoom ? 1.25 : 0.92,
        chroma: isSp || doZoom ? 1.3 : 0.95,
        rainbow: isSp ? 1.0 : 0.75,
        durationMs: 420
      });
    }

    if (isSp) this.addPopup(`${attacker.typeProfile?.short || '必殺'}!! +${dmgGain}%`, mx, my - 46, spColor);
    else if (isGuardBreak) this.addPopup(`ガードブレイク!! +${dmgGain}%`, mx, my - 44, '#ff6a00');
    else if (isInterrupt) this.addPopup(`割り込み!! +${dmgGain}%`, mx, my - 40, '#ff2d78');
    else if (defHasArmor) this.addPopup(`アーマー軽減! +${dmgGain}%`, mx, my - 38, '#4ade80');
    else this.addPopup(`+${dmgGain}%`, mx, my - 34, isKick ? '#ff9f1c' : '#ffe047');

    this.triggerQuipBalloon(victim.damage >= 80 ? victim : attacker, victim.damage >= 80 ? 'hit' : 'attack', now);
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

  /**
   * 現在の吹っ飛び初速でリング外（場外KOライン）へ確実に飛ぶか事前シミュレーション（詐欺ズームゼロ！）
   */
  predictRagdollKO(victim, vx, vy) {
    const halfFloor = this.floorW * 0.5;
    const blastLeft = CENTER_X - halfFloor - 145;
    const blastRight = CENTER_X + halfFloor + 145;
    const isIce = this.stageMode === 'ice';
    let sx = victim.x;
    let sy = victim.y;
    let svx = vx;
    let svy = vy;
    const restY = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;

    for (let step = 0; step < 85; step++) {
      svy += 0.62;
      sx += svx;
      sy += svy;
      const overFloor = Math.abs(sx - CENTER_X) <= halfFloor + 20;
      if (overFloor && sy >= restY && svy > 0) {
        sy = restY;
        svy = 0;
        svx *= isIce ? 0.945 : 0.84;
      } else {
        svx *= 0.985;
      }
      if (sx < blastLeft - 18 || sx > blastRight + 18 || sy > FLOOR_Y + 140) {
        return true;
      }
      if (overFloor && Math.abs(svx) < 0.8 && Math.abs(svy) < 0.5) {
        return false;
      }
    }
    return false;
  }

  updateCpuAI(now) {
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished || this.spCutin || this.finishZoom) return;
    if (now < this.roundPauseUntil || now < this.aiNextThinkAt) return;

    const cpu = this.p2;
    const foe = this.p1;
    const dist = Math.abs(foe.x - cpu.x);

    // 1) SP MAXなら間合いに入った瞬間ド派手にぶっ放す！
    if ((cpu.spGauge || 0) >= 100 && dist <= 275 && this.canStartAction(cpu, now, 'sp') && Math.random() < 0.55) {
      this.triggerAction('p2', 'sp', now);
      this.aiNextThinkAt = now + 750;
      return;
    }

    // 2) プレイヤーの予備動作を見て人間らしく3すくみ反応（反応確率を適度に抑えて楽しく勝てるバランス！）
    const foeAct = foe.action;
    const foePh = this.getActionPhase(foe, now);
    if (foeAct && foePh.phase === 'startup' && dist <= 220) {
      const reactRoll = Math.random();
      if (foeAct.kind === 'kick' && reactRoll < 0.44 && this.canStartAction(cpu, now, 'punch')) {
        this.triggerAction('p2', 'punch', now);
        this.aiNextThinkAt = now + 420;
        return;
      }
      if (foeAct.kind === 'punch' && reactRoll < 0.36 && this.canStartAction(cpu, now, 'guard')) {
        this.triggerAction('p2', 'guard', now);
        this.aiNextThinkAt = now + 460;
        return;
      }
    }

    if (foeAct && foeAct.kind === 'guard' && foePh.phase === 'active' && dist <= 225 && Math.random() < 0.56) {
      if (this.canStartAction(cpu, now, 'kick')) {
        this.triggerAction('p2', 'kick', now);
        this.aiNextThinkAt = now + 520;
        return;
      }
    }

    // 3) 通常時の攻め（殴り・蹴り・様子見ガードをバランスよく混ぜる）
    this.aiNextThinkAt = now + 340 + Math.random() * 340;
    if (dist <= 205) {
      const r = Math.random();
      if (r < 0.46) this.triggerAction('p2', 'punch', now);
      else if (r < 0.78) this.triggerAction('p2', 'kick', now);
      else if (r < 0.94) this.triggerAction('p2', 'guard', now);
    }
  }

  stepPhysics(now) {
    if (this.activeRush || this.activeThrow) {
      this.updateActiveSpSequences(now);
      return;
    }
    const halfFloor = this.floorW * 0.5;
    const restY = FLOOR_Y - FIGHTER_DRAW_SIZE * 0.45;
    const isIce = this.stageMode === 'ice';
    const dist = Math.abs(this.p2.x - this.p1.x);

    // 1) オート間合い詰め（互いに152px付近の緊張感ある殴り合い距離へ自然にステップ！）
    for (const [f, foe] of [[this.p1, this.p2], [this.p2, this.p1]]) {
      const overFloor = Math.abs(f.x - CENTER_X) <= halfFloor + 14;
      const inHurt = now < f.stunUntil || now < f.hurtUntil - 350;

      if (f.grounded && overFloor && !inHurt) {
        const dirToFoe = foe.x >= f.x ? 1 : -1;
        f.facing = dirToFoe;
        const spdStat = f.fighter?.stats?.speed || 60;
        const stepSpd = 3.2 + (spdStat / 100) * 1.8;

        const a = f.action;
        const ph = this.getActionPhase(f, now);
        if (a && ph.phase === 'active' && (a.kind === 'punch' || a.kind === 'kick' || a.kind === 'sp')) {
          // 攻撃の踏み込み前進！
          const lunge = a.kind === 'kick' ? 5.6 : (a.kind === 'sp' ? 4.8 : 3.2);
          if (dist > 102) f.vx += (dirToFoe * lunge - f.vx) * 0.35;
        } else if (!a) {
          // 待機中はリング内に踏ん張りつつ、間合いが遠ければ自動で接近！
          if (dist > 164) {
            f.vx += (dirToFoe * stepSpd - f.vx) * (isIce ? 0.14 : 0.28);
          } else if (dist < 118) {
            f.vx += (-dirToFoe * 2.2 - f.vx) * 0.25;
          } else {
            f.vx *= isIce ? 0.92 : 0.78;
          }
          // 自分がリング端ギリギリにいる時は少し内側へ踏ん張る
          const distFromCenter = f.x - CENTER_X;
          if (Math.abs(distFromCenter) > halfFloor - 26 && Math.sign(distFromCenter) * f.vx > 0) {
            f.vx *= 0.5;
          }
        } else {
          f.vx *= isIce ? 0.92 : 0.80;
        }
      }

      // 重力・移動積分
      f.vy += 0.62;
      f.x += f.vx;
      f.y += f.vy;

      const nowOverFloor = Math.abs(f.x - CENTER_X) <= halfFloor + 20;
      if (nowOverFloor && f.y >= restY && f.vy >= 0 && f.y <= restY + 34) {
        f.y = restY;
        f.vy = 0;
        f.grounded = true;
        if (inHurt) {
          f.vx *= isIce ? 0.945 : 0.84;
        }
      } else {
        f.grounded = false;
        f.vx *= 0.985;
      }

      // 回転・姿勢復元
      if (now < f.hurtUntil || !f.grounded) {
        f.angle += f.angVel;
        f.angVel *= 0.96;
      } else {
        f.angle *= 0.78;
        f.angVel = 0;
      }

      // 高速吹っ飛び時の残像
      if (Math.hypot(f.vx, f.vy) >= 9.5 && Math.random() < 0.55) {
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

    // キャラ同士が重なりすぎないソフト押し出し（リング内のみ）
    const curDist = this.p2.x - this.p1.x;
    if (Math.abs(curDist) < 92 && Math.abs(this.p1.y - this.p2.y) < 70 && this.p1.grounded && this.p2.grounded) {
      const sign = curDist >= 0 ? 1 : -1;
      const overlap = (92 - Math.abs(curDist)) * 0.45;
      this.p1.x -= sign * overlap;
      this.p2.x += sign * overlap;
    }

    this.resolveCombatStep(now);
    this.checkBlastKO(now);
  }

  checkBlastKO(now) {
    if (this.finished || now < this.roundPauseUntil) return;
    const halfFloor = this.floorW * 0.5;
    const blastLeft = CENTER_X - halfFloor - 145;
    const blastRight = CENTER_X + halfFloor + 145;
    const blastBottom = FLOOR_Y + 138;

    const excess = (f) => {
      const exL = Math.max(0, blastLeft - f.x);
      const exR = Math.max(0, f.x - blastRight);
      const exB = Math.max(0, f.y - blastBottom);
      return Math.max(exL, exR, exB);
    };

    const e1 = excess(this.p1);
    const e2 = excess(this.p2);
    if (e1 <= 0 && e2 <= 0) return;

    // 公正な同時場外判定：より大きく場外ラインを越えた（先に落ちた）側を敗者とする！
    const p1Lost = e1 > e2;
    const loser = p1Lost ? this.p1 : this.p2;
    if (p1Lost) this.p2Wins++;
    else this.p1Wins++;

    const lx = Math.max(24, Math.min(WORLD_W - 24, loser.x));
    const ly = Math.max(24, Math.min(WORLD_H - 24, loser.y));
    const inAng = Math.atan2(WORLD_H * 0.45 - ly, CENTER_X - lx);
    this.koBlast = {
      x: lx,
      y: ly,
      ang: inAng,
      col: p1Lost ? '#00b4ff' : '#ff2d78',
      born: now,
      dur: 740
    };
    this.camShake?.add(0.9, Math.cos(inAng), Math.sin(inAng), 15);
    this.spawnBurst(lx, ly, '#ffe047', 24);
    this.spawnBurst(lx, ly, this.koBlast.col, 18);

    if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
      this.finished = true;
      this.notifySpUI();
      setBgmIntensity('normal');
      this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
      const p1Won = this.p1Wins >= this.targetWins;
      const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
      this.callbacks.onHighlight?.('climax', '③ タイマンボコスカ乱闘で豪快場外KO決着!!', 500);
      this.callbacks.onFinish?.(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
    } else {
      playSE('hit_heavy', 0.96);
      playSE('cheer_round', 0.86);
      const scorer = p1Lost ? this.p2Name : this.p1Name;
      announceAction('rag_round', `${scorer}が1本先取だァ！\n次いくゾォ！`);
      this.roundPauseUntil = now + 1280;
      this.notifySpUI();
      this.roundTimer = setTimeout(() => {
        if (!this.finished && this.running) this.resetPositionsForNextRound();
      }, 1220);
    }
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
      f.damage = 0;
      f.hurtUntil = 0;
      f.stunUntil = 0;
      f.action = null;
      f.cooldownUntil = 0;
      f.comboCount = 0;
    };
    this.currentRound++;
    resetF(this.p1, CENTER_X - 115, 1);
    resetF(this.p2, CENTER_X + 115, -1);
    this.activeThrow = null;
    this.activeRush = null;
    this.p1.armorUntil = 0;
    this.p2.armorUntil = 0;
    this.finishZoom = null;
    this.roundCutin = { text: `ROUND ${this.currentRound}`, born: now, dur: 940 };
    this.roundPauseUntil = now + 960;
    playSE('gong_start', 0.88);
    this.notifySpUI();
  }

  unlockAfterGo() {
    const now = performance.now();
    this.readyLocked = false;
    this.lastFrameAt = now;
    this.physicsAccum = 0;
    // ROUND 1 は main.js の「ROUND 1 READY... → FIGHT!!」で表示済みのため重複演出なしで即開戦！
    this.roundCutin = null;
    this.roundPauseUntil = 0;
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    this.callbacks.onTurn?.('殴る ＞ 蹴る ＞ ガード ＞ 殴る！読み合いで場外へ吹っ飛ばせ！');
    this.notifySpUI();
  }

  updateSpCutin(now) {
    const ci = this.spCutin;
    if (!ci) return;
    if (now - ci.startAt >= ci.dur) {
      const actor = ci.actor;
      this.spCutin = null;
      const timings = this.getActionTimings(actor, 'sp');
      actor.action = {
        kind: 'sp',
        startAt: now,
        ...timings,
        hitResolved: false,
        counterTriggered: false
      };
      playComicFoley('sp_launch', 1.0);
    }
  }

  start() {
    this.running = true;
    this.lastFrameAt = performance.now();
    const step = () => {
      if (!this.running) return;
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
        this.activeThrow = null;
    this.activeRush = null;
    this.p1.armorUntil = 0;
    this.p2.armorUntil = 0;
    this.finishZoom = null;
      }

      if (!this.readyLocked && !this.finished && now >= this.hitStopUntil) {
        if (now >= this.roundPauseUntil) {
          this.physicsAccum += dt;
          let sub = 0;
          while (this.physicsAccum >= FIXED_DT && sub < 3) {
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
        this.notifySpUI();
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
      ? `鉄壁の真顔カウンター王：${c1.counters >= c2.counters ? this.p1Name : this.p2Name}（カウンター ${topCounters}回）`
      : `タイマンボコスカ大乱闘王：${topName}（直撃 ${Math.max(c1.hits, c2.hits)}発）`;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      turnMode: 'turn',
      funnyAward,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  computeViewLayout() {
    const rect = this.canvas.getBoundingClientRect();
    // 縦持ちスマホでCSS rotate(90deg)適用時は clientWidth/clientHeight が論理横幅・縦幅を正確に返す！
    const cssW = Math.max(320, Math.round(this.canvas.clientWidth || rect.width || window.innerWidth || 840));
    const cssH = Math.max(180, Math.round(this.canvas.clientHeight || rect.height || window.innerHeight || 390));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const isCompact = cssH < 360 || cssW < 700;
    const hudTopY = isCompact ? 6 : 10;
    const hudCardH = isCompact ? 50 : 64;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 6 : 10);

    const playH = Math.max(120, cssH - hudSafeBottomPx);
    const scaleX = cssW / WORLD_W;
    const scaleY = playH / (WORLD_H - 40);
    const scale = Math.min(scaleX, scaleY);
    const originX = cssW * 0.5 - CENTER_X * scale;
    const originY = hudSafeBottomPx + (playH - (WORLD_H - 52) * scale) * 0.5 - 24 * scale;

    return { cssW, cssH, dpr, isCompact, hudTopY, hudCardH, hudSafeBottomPx, scale, originX, originY };
  }

  drawFighterAndVfx(ctx, f, now) {
    const ph = this.getActionPhase(f, now);
    const act = f.action;
    const isHurt = now < f.hurtUntil;

    let pose = 'idle';
    if (isHurt) pose = 'hurt';
    else if (act) {
      if (act.kind === 'punch') pose = ph.phase === 'startup' ? 'windup_punch' : (ph.phase === 'active' ? 'punch' : 'idle');
      else if (act.kind === 'kick') pose = ph.phase === 'startup' ? 'windup_kick' : (ph.phase === 'active' ? 'kick' : 'idle');
      else if (act.kind === 'guard') pose = ph.phase === 'active' ? 'guard' : 'idle';
      else if (act.kind === 'sp') pose = ph.phase === 'startup' ? 'sp_windup' : (ph.phase === 'active' ? 'sp' : 'idle');
    }

    ctx.save();
    ctx.translate(f.x, f.y);

    // 地面のソフト影
    if (f.grounded) {
      ctx.fillStyle = 'rgba(28, 16, 59, 0.22)';
      ctx.beginPath();
      ctx.ellipse(0, FIGHTER_DRAW_SIZE * 0.44, 46, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 予備動作テレグラフ（相手が何を出そうとしているか目で読んで対応できる！）
    if (act && ph.phase === 'startup' && (act.kind === 'punch' || act.kind === 'kick' || act.kind === 'sp')) {
      const tCol = act.kind === 'sp' ? '#ffe047' : (act.kind === 'kick' ? '#ff7b00' : '#ff2d78');
      const tTxt = act.kind === 'sp' ? 'SP!!' : (act.kind === 'kick' ? '蹴り!' : '殴り!');
      ctx.save();
      ctx.strokeStyle = tCol;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.45 + 0.45 * ph.progress;
      ctx.beginPath();
      ctx.arc(0, 0, 62 - ph.progress * 14, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#1c103b';
      ctx.strokeStyle = tCol;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(-34, -FIGHTER_DRAW_SIZE * 0.62 - 14, 68, 24, 12);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 13px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = tCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tTxt, 0, -FIGHTER_DRAW_SIZE * 0.62 - 1.5);
      ctx.restore();
    }

    // WEIGHT スーパーアーマー発動中のオーラリング！
    if (now < (f.armorUntil || 0)) {
      const pulse = 1 + 0.06 * Math.sin(now * 0.022);
      ctx.save();
      ctx.strokeStyle = '#4ade80';
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, -4, 78 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // キャラ本体（カスタム技ポーズ写真 ＞ MediaPipe骨格自動変形 ＞ フォールバック）
    ctx.save();
    ctx.rotate(f.angle);
    drawHybridActionFighter(ctx, f.fighter, {
      drawSize: FIGHTER_DRAW_SIZE,
      facing: f.facing,
      pose,
      poseProgress: ph.progress,
      isHurt,
      timeSec: now * 0.001
    });
    ctx.restore();

    // 王道格ゲー技エフェクト（ハリセン完全廃止！拳の衝撃波／飛び蹴り炎アーク／クロスガード盾／4タイプSP波動）
    if (act && ph.phase === 'active') {
      ctx.save();
      ctx.scale(f.facing, 1);
      if (act.kind === 'punch') {
        const p = Math.sin(ph.progress * Math.PI);
        const reach = 38 + p * 96;
        const punchCol = f.owner === 'p1' ? '#00c2ff' : '#ff2d78';
        // ストレート拳の衝撃アーク
        ctx.strokeStyle = punchCol;
        ctx.lineWidth = 12 * Math.max(0.35, p);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(reach * 0.72, -10, 48 + p * 18, -0.92, 0.92);
        ctx.stroke();
        ctx.strokeStyle = '#fff59d';
        ctx.lineWidth = 5 * Math.max(0.35, p);
        ctx.beginPath();
        ctx.arc(reach * 0.76, -10, 40 + p * 14, -0.78, 0.78);
        ctx.stroke();
        // 高速パンチ衝撃リング
        ctx.fillStyle = 'rgba(255, 224, 71, 0.35)';
        ctx.beginPath();
        ctx.ellipse(reach + 16, -10, 14 + p * 16, 26 + p * 12, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (act.kind === 'sp') {
        const p = Math.sin(ph.progress * Math.PI);
        const spCol = f.typeProfile?.color || '#ff2d55';
        const reach = 64 + p * 150;
        // タイプ別必殺衝撃波（POWER紅蓮正拳／WEIGHT地震波／SPEED電光／ROLL旋風）
        ctx.strokeStyle = spCol;
        ctx.lineWidth = 22 * Math.max(0.35, p);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(reach * 0.65, -8, 86 + p * 26, -1.05, 1.05);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8 * Math.max(0.35, p);
        ctx.beginPath();
        ctx.arc(reach * 0.72, -8, 70 + p * 20, -0.88, 0.88);
        ctx.stroke();
      } else if (act.kind === 'kick') {
        const p = Math.sin(ph.progress * Math.PI);
        ctx.strokeStyle = '#ff7b00';
        ctx.lineWidth = 12 * Math.max(0.35, p);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(14, 18);
        ctx.lineTo(95 + p * 54, -14);
        ctx.stroke();
        ctx.strokeStyle = '#fff59d';
        ctx.lineWidth = 5 * Math.max(0.35, p);
        ctx.beginPath();
        ctx.moveTo(22, 16);
        ctx.lineTo(92 + p * 50, -13);
        ctx.stroke();
      } else if (act.kind === 'guard') {
        // クロスガード・エネルギーシールド
        const pulse = 1 + 0.04 * Math.sin(now * 0.025);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(14, -4, 72 * pulse, -Math.PI * 0.58, Math.PI * 0.58);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -4, 74 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // 頭上ミニ識別マーカー（1P青▽ / 2Pピンク▽）
    const appSt = getAppSettings();
    const tagCol = f.owner === 'p1' ? '#00b4ff' : '#ff2d78';
    const tagY = -FIGHTER_DRAW_SIZE * 0.54;
    ctx.fillStyle = tagCol;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-9, tagY - 10);
    ctx.lineTo(9, tagY - 10);
    ctx.lineTo(0, tagY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (appSt.colorblindAssist) {
      ctx.font = '900 12px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3;
      const sym = f.owner === 'p1' ? '★' : '◆';
      ctx.strokeText(sym, 0, tagY - 14);
      ctx.fillText(sym, 0, tagY - 14);
    }

    ctx.restore();
  }

  drawArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    // 右上の設定ボタン（幅約74px）に絶対被らない安全余白を確保！
    const rightSafePad = isCompact ? 76 : 96;
    const leftPad = isCompact ? 10 : Math.max(96, Math.floor(cssW * 0.06));
    const centerBadgeW = isCompact ? 94 : 132;
    const availSideW = Math.min(
      cssW * 0.5 - centerBadgeW * 0.5 - leftPad - 8,
      cssW * 0.5 - centerBadgeW * 0.5 - rightSafePad - 8
    );
    const cardW = Math.max(132, Math.min(260, Math.floor(availSideW)));
    const leftX = Math.max(8, Math.floor(cssW * 0.5 - centerBadgeW * 0.5 - 8 - cardW));
    const rightX = Math.floor(cssW * 0.5 + centerBadgeW * 0.5 + 8);

    const drawSideCard = (x, f, dispName, wins, isP1) => {
      const accent = isP1 ? '#00b4ff' : '#ff2d78';
      const gradEnd = isP1 ? '#006bc2' : '#bd1252';
      ctx.save();
      const grad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudCardH);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, gradEnd);

      ctx.fillStyle = grad;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(x, hudTopY, cardW, hudCardH, 12);
      ctx.fill();
      ctx.stroke();

      // プレイヤープロフィール画像（未登録時は出場キャラ）
      const avSz = isCompact ? 34 : 44;
      const avX = isP1 ? x + 6 : x + cardW - avSz - 6;
      const avY = hudTopY + (hudCardH - avSz) * 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(avX, avY, avSz, avSz, 8);
      ctx.fill();
      ctx.stroke();
      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        f.fighter,
        now < f.hurtUntil
      );
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, avX + 2, avY + 2, avSz - 4, avSz - 4, 6);
      }
      // タイプ識別カラーチップ（アバター下辺に小さく表示）
      const tp = f.typeProfile || RAGDOLL_SP_TYPES.power;
      ctx.fillStyle = tp.color;
      ctx.beginPath();
      ctx.roundRect(avX, avY + avSz - 11, avSz, 11, 4);
      ctx.fill();
      ctx.font = '900 8px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tp.statLabel, avX + avSz * 0.5, avY + avSz - 5.2, avSz - 2);
      ctx.textBaseline = 'alphabetic';

      const textX = isP1 ? avX + avSz + 6 : x + 6;
      const textW = cardW - avSz - 18;

      // 名前
      const labelName = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 11 : 13.5}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3;
      const nameDrawX = isP1 ? textX : textX + textW;
      ctx.strokeText(labelName, nameDrawX, hudTopY + (isCompact ? 14 : 18), textW);
      ctx.fillText(labelName, nameDrawX, hudTopY + (isCompact ? 14 : 18), textW);

      // 勝利星★
      const starR = isCompact ? 5.5 : 7;
      const starGap = isCompact ? 13 : 16;
      const starY = hudTopY + (isCompact ? 26 : 33);
      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? textX + starR + i * starGap
          : textX + textW - starR - (this.targetWins - 1 - i) * starGap;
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
        ctx.fillStyle = filled ? '#ffe047' : 'rgba(20, 11, 46, 0.45)';
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // ダメージ％
      const dmg = Math.round(f.damage || 0);
      let popSc = 1.0;
      if (f.dmgPopAt > 0 && !appSt.reduceFlash) {
        const age = (now - f.dmgPopAt) / 340;
        if (age >= 0 && age < 1) popSc = 1 + (1 - EASINGS.easeOutElastic(age)) * 0.36;
      }
      const pctCol = dmg >= 90 ? '#ff3864' : (dmg >= 50 ? '#ffe047' : '#ffffff');
      const pctX = isP1 ? textX + textW : textX;
      ctx.save();
      ctx.translate(pctX, hudTopY + (isCompact ? 34 : 42));
      ctx.scale(popSc, popSc);
      ctx.font = `900 ${isCompact ? 19 : 25}px "Lilita One", sans-serif`;
      ctx.textAlign = isP1 ? 'right' : 'left';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4.5;
      ctx.fillStyle = pctCol;
      ctx.strokeText(`${dmg}%`, 0, 0);
      ctx.fillText(`${dmg}%`, 0, 0);
      ctx.restore();

      // SPミニゲージバー（カード下辺）
      const spRatio = Math.max(0, Math.min(1, (f.spGauge || 0) / 100));
      const barY = hudTopY + hudCardH - (isCompact ? 9 : 11);
      const barH = isCompact ? 5.5 : 7;
      ctx.fillStyle = 'rgba(20, 11, 46, 0.58)';
      ctx.beginPath();
      ctx.roundRect(textX, barY, textW, barH, 4);
      ctx.fill();
      if (spRatio > 0) {
        ctx.fillStyle = spRatio >= 1 ? '#ffe047' : '#38bdf8';
        ctx.beginPath();
        ctx.roundRect(textX, barY, Math.max(4, textW * spRatio), barH, 4);
        ctx.fill();
      }
      ctx.restore();
    };

    drawSideCard(leftX, this.p1, this.p1Name, this.p1Wins, true);
    drawSideCard(rightX, this.p2, this.p2Name, this.p2Wins, false);

    // 中央 ROUND ＆ 3すくみミニガイド
    const bx = cssW * 0.5 - centerBadgeW * 0.5;
    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(bx, hudTopY, centerBadgeW, hudCardH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 ${isCompact ? 14 : 18}px "Luckiest Guy", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`ROUND ${this.currentRound}`, cssW * 0.5, hudTopY + (isCompact ? 17 : 22));

    ctx.font = `800 ${isCompact ? 9.5 : 11}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#e2dbff';
    ctx.fillText('殴＞蹴＞守＞殴', cssW * 0.5, hudTopY + hudCardH - (isCompact ? 12 : 14));
    ctx.restore();
  }

  drawSpCutinOverlay(ctx, view, now) {
    const ci = this.spCutin;
    if (!ci) return;
    const p = Math.min(1, (now - ci.startAt) / ci.dur);
    const { cssW, cssH, isCompact } = view;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 8, 36, 0.72)';
    ctx.fillRect(0, 0, cssW, cssH);

    // 斜め帯カットイン（キャラのタイプ別カラー＆必殺技名！）
    const spProf = ci.actor?.typeProfile || RAGDOLL_SP_TYPES.power;
    const cols = spProf.bandGrad || ['#ff7b00', '#ffe047', '#ff2d78'];
    ctx.save();
    ctx.translate(cssW * 0.5, cssH * 0.5);
    ctx.rotate(-0.10);
    const bandH = isCompact ? 116 : 156;
    const grad = ctx.createLinearGradient(-cssW, 0, cssW, 0);
    grad.addColorStop(0, cols[0]);
    grad.addColorStop(0.5, cols[1]);
    grad.addColorStop(1, cols[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(-cssW, -bandH * 0.5, cssW * 2, bandH);
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 6;
    ctx.strokeRect(-cssW, -bandH * 0.5, cssW * 2, bandH);

    const sprite = getFighterDrawable(ci.actor.fighter, false);
    if (sprite) {
      const spSz = isCompact ? 110 : 146;
      const slideX = -cssW * 0.24 + EASINGS.easeOutCubic(Math.min(1, p * 1.6)) * 28;
      ctx.drawImage(sprite, slideX - spSz * 0.5, -spSz * 0.5, spSz, spSz);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${isCompact ? 20 : 28}px "Luckiest Guy", sans-serif`;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 6;
    ctx.fillStyle = '#ffffff';
    ctx.strokeText('SP SMASH!!', cssW * 0.08, -22);
    ctx.fillText('SP SMASH!!', cssW * 0.08, -22);

    ctx.font = `400 ${isCompact ? 24 : 36}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
    ctx.lineWidth = 8;
    ctx.fillStyle = '#fff9c4';
    ctx.strokeText(spProf.name, cssW * 0.08, 20);
    ctx.fillText(spProf.name, cssW * 0.08, 20);
    ctx.restore();
    ctx.restore();
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ctx = this.ctx;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. 全面カバー背景
    ctx.save();
    if (this.bgImg.complete && this.bgImg.naturalWidth > 0) {
      const bgScale = Math.max(view.cssW / this.bgImg.naturalWidth, view.cssH / this.bgImg.naturalHeight);
      const dw = this.bgImg.naturalWidth * bgScale;
      const dh = this.bgImg.naturalHeight * bgScale;
      ctx.drawImage(this.bgImg, (view.cssW - dw) / 2, (view.cssH - dh) / 2, dw, dh);
    } else {
      const bg = ctx.createLinearGradient(0, 0, 0, view.cssH);
      bg.addColorStop(0, '#c8f0ff');
      bg.addColorStop(1, '#fff3cf');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    if (this.stageMode === 'ice') {
      ctx.fillStyle = 'rgba(180, 238, 255, 0.28)';
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    ctx.restore();

    // 2. ワールド座標系（フィニッシュズーム＋シェイク込み）
    ctx.save();
    let zoomFactor = 1.0;
    let zoomFocusX = view.cssW * 0.5;
    let zoomFocusY = view.cssH * 0.5;
    if (this.finishZoom) {
      const fz = this.finishZoom;
      const el = now - fz.startAt;
      if (el < fz.zoomInMs) {
        zoomFactor = 1 + 0.42 * EASINGS.easeOutCubic(el / fz.zoomInMs);
      } else if (el < fz.zoomInMs + fz.freezeMs) {
        zoomFactor = 1.42;
      } else {
        const relP = Math.min(1, (el - fz.zoomInMs - fz.freezeMs) / fz.releaseMs);
        zoomFactor = 1.42 - 0.42 * EASINGS.easeOutCubic(relP);
      }
      zoomFocusX = view.originX + fz.x * view.scale;
      zoomFocusY = view.originY + fz.y * view.scale;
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

    // 1本道バラエティリング台座（左右端に危険ストライプ付き！）
    const isIce = this.stageMode === 'ice';
    const fx = CENTER_X - this.floorW * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(28, 16, 59, 0.25)';
    ctx.beginPath();
    ctx.roundRect(fx + 6, FLOOR_Y + 9, this.floorW, FLOOR_H, 18);
    ctx.fill();

    ctx.fillStyle = isIce ? '#38bdf8' : '#ff477e';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(fx, FLOOR_Y, this.floorW, FLOOR_H, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isIce ? '#e0fbff' : '#ffe047';
    ctx.beginPath();
    ctx.roundRect(fx + 4, FLOOR_Y + 3, this.floorW - 8, 19, 12);
    ctx.fill();
    ctx.stroke();

    // 左右の崖際危険マーカー
    ctx.fillStyle = '#ff2442';
    ctx.fillRect(fx + 14, FLOOR_Y + 5, 22, 13);
    ctx.fillRect(fx + this.floorW - 36, FLOOR_Y + 5, 22, 13);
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
      ctx.scale(tr.facing || 1, 1);
      ctx.rotate(tr.angle || 0);
      ctx.drawImage(sprite, -64, -64, 128, 128);
      ctx.restore();
    }

    // ファイター＆技エフェクト描画
    this.drawFighterAndVfx(ctx, this.p1, now);
    this.drawFighterAndVfx(ctx, this.p2, now);

    // 衝撃波リング
    this.shockRings = this.shockRings.filter((sr) => now - sr.born < sr.dur);
    for (const sr of this.shockRings) {
      const p = (now - sr.born) / sr.dur;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = sr.color;
      ctx.lineWidth = 7 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(sr.x, sr.y, 20 + p * sr.maxR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // ヒットフラッシュ
    this.flashes = this.flashes.filter((f) => now - f.born < 300);
    for (const fl of this.flashes) {
      if (this.hitFlashImg.complete && this.hitFlashImg.naturalWidth >= 2048) {
        const fi = Math.max(0, Math.min(7, Math.floor(((now - fl.born) / 300) * 8)));
        const sz = fl.size || 156;
        ctx.drawImage(this.hitFlashImg, fi * 256, 0, 256, 256, fl.x - sz * 0.5, fl.y - sz * 0.5, sz, sz);
      }
    }

    // パーティクル
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.24;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = pt.color;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - p * 0.3), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 場外KOバーストビーム
    if (this.koBlast) {
      const el = now - this.koBlast.born;
      if (el < this.koBlast.dur) {
        const p = el / this.koBlast.dur;
        ctx.save();
        ctx.translate(this.koBlast.x, this.koBlast.y);
        ctx.rotate(this.koBlast.ang);
        ctx.globalAlpha = Math.max(0, 1 - p);
        const beamLen = 180 + p * 420;
        const beamW = 92 * (1 - p * 0.45);
        ctx.fillStyle = this.koBlast.col;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(beamLen, -beamW);
        ctx.lineTo(beamLen, beamW);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff799';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(beamLen * 0.85, -beamW * 0.45);
        ctx.lineTo(beamLen * 0.85, beamW * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        this.koBlast = null;
      }
    }

    // ポップアップ文字
    this.popups = this.popups.filter((pp) => now - pp.born < pp.dur);
    for (const pp of this.popups) {
      const p = (now - pp.born) / pp.dur;
      const alpha = p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1;
      const sc = p < 0.16 ? 0.65 + (p / 0.16) * 0.45 : 1.0;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pp.x, pp.y - p * 34);
      ctx.scale(sc, sc);
      ctx.font = '900 24px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 6;
      ctx.fillStyle = pp.color;
      ctx.strokeText(pp.text, 0, 0);
      ctx.fillText(pp.text, 0, 0);
      ctx.restore();
    }

    // 一言吹き出し
    this.balloons = this.balloons.filter((b) => now - b.born < (b.dur || 1150));
    for (const b of this.balloons) {
      const sp = b.owner === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(120, Math.min(WORLD_W - 120, sp.x));
      const by = Math.max(70, sp.y - 110);
      ctx.save();
      ctx.translate(bx, by);
      ctx.font = '800 16px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(220, Math.max(96, ctx.measureText(b.text).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -19, tw, 38, 19); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1, tw - 18);
      ctx.restore();
    }

    // スタンプ吹き出し
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    for (const b of this.emoteBubbles) {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const target = b.actor === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(115, Math.min(WORLD_W - 115, target.x));
      const by = Math.max(66, target.y - 126 - Math.min(18, p * 24));
      const col = b.actor === 'p1' ? '#0088ff' : '#ff2d78';
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(210, Math.max(82, ctx.measureText(b.text).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -20, tw, 40, 20); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1, tw - 18);
      ctx.restore();
    }

    ctx.restore();

    // 3. スクリーン座標系：上部HUD ＋ ROUNDカットイン ＋ SPカットイン
    this.drawArcadeHUD(ctx, view, now);

    if (this.roundCutin) {
      const el = now - this.roundCutin.born;
      if (el < this.roundCutin.dur) {
        const p = el / this.roundCutin.dur;
        const alpha = p < 0.18 ? p / 0.18 : (p > 0.74 ? Math.max(0, (1 - p) / 0.26) : 1);
        const bandY = Math.round(view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.44);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(20, 11, 46, 0.54)';
        ctx.fillRect(0, bandY - 34, view.cssW, 68);
        ctx.font = `400 ${view.isCompact ? 32 : 46}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 8;
        ctx.fillStyle = '#ffe047';
        ctx.strokeText(this.roundCutin.text, view.cssW * 0.5, bandY + 2);
        ctx.fillText(this.roundCutin.text, view.cssW * 0.5, bandY + 2);
        ctx.restore();
      } else {
        this.roundCutin = null;
      }
    }

    if (this.spCutin) {
      this.drawSpCutinOverlay(ctx, view, now);
    }

    battleShaderFX.renderFrom2D(this.canvas, now);
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    if (this.roundTimer) clearTimeout(this.roundTimer);
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
