import Matter from 'matter-js';
import decomp from 'poly-decomp';
import { playSE, playComboChime, playComicFoley, setBgmIntensity, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog } from './game_core.js';

Matter.Common.setDecomp(decomp);

const WORLD_W = 860;
const WORLD_H = 680;
const WORLD_CENTER_X = WORLD_W / 2; // 430
const FLOOR_Y = 508;
const FLOOR_W = 530;
const FLOOR_H = 44;

const BLAST_LEFT = -96;
const BLAST_RIGHT = WORLD_W + 96;
const BLAST_TOP = -155;
const BLAST_BOTTOM = WORLD_H + 56;

const FIXED_DT = 1000 / 60;
const FIGHTER_DRAW_SIZE = 112;

export class RagdollBrawlGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks;
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myKey = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    this.p1Name = String(opts.p1Name || 'プレイヤー1').slice(0, 6);
    this.p2Name = String(opts.p2Name || (this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU')).slice(0, 6);

    this.targetWins = Math.max(1, Math.min(3, Number(opts.ragdollTargetWins) || 2));
    const st = opts.ragdollStage;
    this.stageMode = (st === 'platforms' || st === 'ice') ? st : 'standard';

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.currentRound = 1;
    this.readyLocked = true;
    this.finished = false;
    this.roundPauseUntil = 0;
    this.hitStopUntil = 0;
    this.roundCutin = null;
    this.koBlast = null;

    this.camShake = new TraumaCamera({ maxPx: 22, maxRot: 0.015, decayPerSec: 2.3 });
    this._shakeLegacy = 0;
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('ragdoll', Number(opts.matchSeed) || 0);

    this.harisenHitsCount = { p1: 0, p2: 0 };
    this.balloons = [];
    this.emoteBubbles = [];
    this.flashes = [];
    this.particles = [];
    this.trails = [];
    this.roundTimer = null;
    this.cheerTimer = null;
    this.lastClash = 0;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;

    // 押しっぱなし左右移動入力状態（p1 / p2）
    this.moveInput = { p1: 0, p2: 0 };
    this.aiState = { moveDir: 0, nextDecisionAt: 0 };

    this.bgImg = new Image();
    this.bgImg.src = '/assets/ui/stage_ragdoll.jpg';
    this.hitFlashImg = new Image();
    this.hitFlashImg.src = '/assets/ui/vfx_impact_sheet.png';

    this.engine = Matter.Engine.create({ gravity: { x: 0, y: 1.05 } });
    this.setupStageGeometry();

    this.p1 = this.createFighter(WORLD_CENTER_X - 150, FLOOR_Y - 115, p1Fighter, 'p1');
    this.p2 = this.createFighter(WORLD_CENTER_X + 150, FLOOR_Y - 115, p2Fighter, 'p2');

    this.bindPhysicsCollisions();
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.4 && this.camShake) this.camShake.addFromLegacyShake(v);
  }

  setupStageGeometry() {
    const isIce = this.stageMode === 'ice';
    const floorFric = isIce ? 0.035 : 0.62;
    this.stageFloor = Matter.Bodies.rectangle(
      WORLD_CENTER_X,
      FLOOR_Y + FLOOR_H / 2,
      FLOOR_W,
      FLOOR_H,
      {
        isStatic: true,
        friction: floorFric,
        restitution: 0.12,
        label: 'stage_floor'
      }
    );

    this.platforms = [];
    const bodies = [this.stageFloor];
    if (this.stageMode === 'platforms') {
      const specs = [
        { x: WORLD_CENTER_X - 165, y: 356, w: 158, h: 18 },
        { x: WORLD_CENTER_X + 165, y: 356, w: 158, h: 18 }
      ];
      specs.forEach((sp, i) => {
        const pb = Matter.Bodies.rectangle(sp.x, sp.y + sp.h / 2, sp.w, sp.h, {
          isStatic: true,
          friction: 0.58,
          restitution: 0.1,
          label: `plat_${i}`
        });
        pb.platSpec = sp;
        this.platforms.push(pb);
        bodies.push(pb);
      });
    }
    Matter.Composite.add(this.engine.world, bodies);
  }

  createFighter(x, y, fighter, owner) {
    const isIce = this.stageMode === 'ice';
    const wgt = fighter.stats?.weight || 60;
    const dens = 0.0016 + (wgt / 100) * 0.0015;
    const baseOpts = {
      friction: isIce ? 0.03 : 0.48,
      frictionAir: isIce ? 0.010 : 0.018,
      restitution: 0.34,
      density: dens,
      label: owner
    };

    let body = null;
    let spriteOffsetX = 0;
    let spriteOffsetY = 0;

    // 64x64滑らか実写輪郭ポリゴンからそのまま当たり判定を生成（棒手足パーツは完全廃止！）
    try {
      const drawable = getFighterDrawable(fighter, false);
      const profile = extractSmoothHumanColliders(drawable);
      if (profile && profile.fixtures && profile.fixtures.length > 0) {
        const parts = [];
        for (const fx of profile.fixtures) {
          if (!fx.verts || fx.verts.length < 3) continue;
          const worldVerts = fx.verts.map(([vx, vy]) => ({
            x: vx * FIGHTER_DRAW_SIZE,
            y: vy * FIGHTER_DRAW_SIZE
          }));
          const part = Matter.Bodies.fromVertices(0, 0, [worldVerts], {
            ...baseOpts,
            density: dens * (fx.density || 1.0)
          }, true);
          if (part) {
            if (part.parts && part.parts.length > 1) {
              for (let k = 1; k < part.parts.length; k++) parts.push(part.parts[k]);
            } else {
              parts.push(part);
            }
          }
        }
        if (parts.length > 0) {
          body = Matter.Body.create({ ...baseOpts, parts });
          spriteOffsetX = -body.position.x;
          spriteOffsetY = -body.position.y;
          Matter.Body.setPosition(body, { x, y });
        }
      }
    } catch (_) {
      body = null;
    }

    if (!body) {
      body = Matter.Bodies.rectangle(x, y, 60, 92, { ...baseOpts, chamfer: { radius: 18 } });
    }
    body.owner = owner;
    if (body.parts) {
      body.parts.forEach((p) => { p.owner = owner; });
    }

    Matter.Composite.add(this.engine.world, body);
    return {
      owner,
      body,
      fighter,
      spriteOffsetX,
      spriteOffsetY,
      damage: 0,
      dmgPopAt: 0,
      hurtUntil: 0,
      squashAt: 0,
      squashDir: 1,
      harisenSwingAt: 0,
      harisenDidHit: false,
      dropKickAt: 0,
      dropKickActiveUntil: 0,
      comboCount: 0,
      lastHitByAt: 0,
      jumpsLeft: 2,
      grounded: false,
      facing: owner === 'p1' ? 1 : -1
    };
  }

  bindPhysicsCollisions() {
    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      const now = performance.now();
      for (const pair of ev.pairs) {
        const a = pair.bodyA;
        const b = pair.bodyB;
        const oa = a.owner || a.parent?.owner;
        const ob = b.owner || b.parent?.owner;

        // 地面・足場への着地でジャンプ回数回復＆ぷよ着地演出
        const aIsSurf = a.label === 'stage_floor' || String(a.label || '').startsWith('plat_');
        const bIsSurf = b.label === 'stage_floor' || String(b.label || '').startsWith('plat_');
        if ((oa && bIsSurf) || (ob && aIsSurf)) {
          const fObj = (oa === 'p1' || ob === 'p1') ? this.p1 : this.p2;
          const surf = aIsSurf ? a : b;
          const fBottom = fObj.body.bounds.max.y;
          const sTop = surf.bounds.min.y;
          if (fObj.body.velocity.y >= -1.2 && fBottom <= sTop + 26) {
            if (!fObj.grounded && fObj.body.velocity.y > 4.2) {
              fObj.squashAt = now;
              fObj.squashDir = 1;
              this.spawnBurst(fObj.body.position.x, sTop, '#ffffff', 6);
            }
            fObj.grounded = true;
            fObj.jumpsLeft = 2;
          }
          continue;
        }

        // キャラ同士の激突・ドロップキック命中
        if (oa && ob && oa !== ob) {
          if (now - this.lastClash > 220) {
            this.lastClash = now;
            const d1 = this.p1;
            const d2 = this.p2;
            const p1Kick = now < d1.dropKickActiveUntil;
            const p2Kick = now < d2.dropKickActiveUntil;
            let attacker = d1;
            let victim = d2;
            let isKickHit = false;
            if (p1Kick && !p2Kick) {
              attacker = d1; victim = d2; isKickHit = true;
            } else if (p2Kick && !p1Kick) {
              attacker = d2; victim = d1; isKickHit = true;
            } else {
              const s1 = Matter.Body.getSpeed(d1.body);
              const s2 = Matter.Body.getSpeed(d2.body);
              attacker = s1 >= s2 ? d1 : d2;
              victim = attacker === d1 ? d2 : d1;
              isKickHit = p1Kick || p2Kick || Math.max(s1, s2) >= 11.5;
            }
            this.inflictHit(attacker, victim, now, isKickHit ? 'kick' : 'bump');
          }
        }
      }
    });
  }

  spawnBurst(x, y, color, count = 10) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.4 + Math.random() * 6.5;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.4,
        r: 4 + Math.random() * 4,
        color,
        born: now,
        dur: 420 + Math.random() * 180
      });
    }
  }

  inflictHit(attacker, victim, now, hitKind = 'bump') {
    const isHarisen = hitKind === 'harisen';
    const isKick = hitKind === 'kick';

    playSE(isHarisen ? 'harisen' : (isKick ? 'hit_heavy' : 'hit'), isHarisen ? 1.0 : 0.92);
    if (now - victim.lastHitByAt < 2200) {
      attacker.comboCount = Math.min(8, (attacker.comboCount || 0) + 1);
      if (attacker.comboCount >= 2) playComboChime(attacker.comboCount, 0.54);
    } else {
      attacker.comboCount = 1;
    }
    victim.lastHitByAt = now;

    const atkPow = attacker.fighter?.stats?.power || 60;
    const defWgt = victim.fighter?.stats?.weight || 60;
    const baseDmg = isHarisen ? 17 : (isKick ? 14 : 8);
    const dmgGain = Math.round(baseDmg + (atkPow / 100) * (isHarisen ? 11 : 8));
    victim.damage = Math.min(300, victim.damage + dmgGain);
    victim.dmgPopAt = now;
    victim.hurtUntil = now + (isHarisen ? 1050 : 780);
    victim.squashAt = now;
    victim.squashDir = -1;

    if (isHarisen) this.harisenHitsCount[attacker.owner]++;

    const weightResist = Math.max(0.64, 1.18 - (defWgt / 100) * 0.44);
    const baseKb = isHarisen ? 7.6 : (isKick ? 6.8 : 3.8);
    const boost = (baseKb + victim.damage * (isHarisen ? 0.115 : 0.098)) * weightResist;
    const dir = victim.body.position.x >= attacker.body.position.x ? 1 : -1;
    Matter.Body.setVelocity(victim.body, {
      x: dir * boost,
      y: -Math.min(18.5, boost * 0.72 + 2.2)
    });
    Matter.Body.setAngularVelocity(victim.body, dir * (0.28 + Math.min(0.45, victim.damage * 0.0025)));
    victim.grounded = false;

    const mx = (attacker.body.position.x + victim.body.position.x) * 0.5;
    const my = (attacker.body.position.y + victim.body.position.y) * 0.5;
    this.flashes.push({ x: mx, y: my, born: now, size: isHarisen ? 176 : 136 });
    this.spawnBurst(mx, my, isHarisen ? '#ff2d78' : '#ffe047', isHarisen ? 16 : 10);

    // 方向性カメラシェイク＆スマブラ風ヒットストップ
    this.camShake?.add(isHarisen ? 0.62 : (isKick ? 0.46 : 0.28), dir, -0.35, isHarisen ? 11 : 7);
    if (isHarisen || isKick) {
      this.hitStopUntil = now + (isHarisen ? 72 : 52);
    }

    // 吹き出しは重なり厳禁：直前を差し替えて攻撃側のみ1つスッキリ表示！
    const qAtk = sanitizeFighterQuips(attacker.fighter.quips, attacker.owner === 'p1' ? 0 : 1);
    const qDef = sanitizeFighterQuips(victim.fighter.quips, victim.owner === 'p1' ? 0 : 1);
    const showVictimQuip = victim.damage >= 70;
    const speaker = showVictimQuip ? victim : attacker;
    const lineTxt = showVictimQuip ? `「${qDef.hit}」` : `「${qAtk.attack}」`;
    this.balloons = [{
      owner: speaker.owner,
      text: lineTxt,
      col: speaker.owner === 'p1' ? '#0088ff' : '#ff2d78',
      born: now,
      dur: 1200
    }];

    if (isHarisen) {
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, mx / WORLD_W)),
        normY: Math.max(0.1, Math.min(0.9, my / WORLD_H)),
        strength: victim.damage >= 95 ? 1.15 : 0.85,
        chroma: victim.damage >= 95 ? 1.15 : 0.8,
        rainbow: 0.72,
        durationMs: 360
      });
      announceAction('harisen_hit', '巨大ハリセン炸裂ゥ！\nスパーンと顔面直撃だァ！', { minGapMs: 700 });
    } else if (victim.damage >= 100) {
      announceAction('danger', '危険域ッ！\n次の一発で場外へ吹っ飛ぶゾォ！', { minGapMs: 850 });
    }

    this.syncDynamicBgm();
  }

  syncDynamicBgm() {
    if (this.finished) {
      setBgmIntensity('normal');
      return;
    }
    const maxDmg = Math.max(this.p1.damage, this.p2.damage);
    const matchPt = this.p1Wins >= this.targetWins - 1 || this.p2Wins >= this.targetWins - 1;
    if (maxDmg >= 115 || (matchPt && maxDmg >= 75)) setBgmIntensity('climax');
    else if (matchPt || maxDmg >= 75) setBgmIntensity('tension');
    else setBgmIntensity('normal');
  }

  setMoveInput(dir, targetKey = this.myKey) {
    const clean = dir < 0 ? -1 : (dir > 0 ? 1 : 0);
    this.moveInput[targetKey] = clean;
    if (clean !== 0) {
      const actor = targetKey === 'p1' ? this.p1 : this.p2;
      actor.facing = clean;
    }
  }

  applyMove(targetKey, move) {
    const now = performance.now();
    if (this.readyLocked || this.finished || now < this.roundPauseUntil) return;
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    const foe = targetKey === 'p1' ? this.p2 : this.p1;
    const spdStat = actor.fighter?.stats?.speed || 60;
    const spinStat = actor.fighter?.stats?.spin || 60;

    if (move === 'left') {
      actor.facing = -1;
      const vx = Math.max(-9.8, actor.body.velocity.x - (3.8 + (spdStat / 100) * 2.0));
      Matter.Body.setVelocity(actor.body, { x: vx, y: actor.body.velocity.y });
    } else if (move === 'right') {
      actor.facing = 1;
      const vx = Math.min(9.8, actor.body.velocity.x + (3.8 + (spdStat / 100) * 2.0));
      Matter.Body.setVelocity(actor.body, { x: vx, y: actor.body.velocity.y });
    } else if (move === 'jump') {
      if (actor.jumpsLeft <= 0) return;
      actor.jumpsLeft--;
      actor.grounded = false;
      const jumpVy = -(12.6 + (spdStat / 100) * 2.0);
      Matter.Body.setVelocity(actor.body, { x: actor.body.velocity.x, y: jumpVy });
      actor.squashAt = now;
      actor.squashDir = 1;
      this.spawnBurst(actor.body.position.x, actor.body.bounds.max.y, actor.jumpsLeft === 0 ? '#5ce1ff' : '#ffffff', 7);
      playSE('pop', 0.7);
      this.commandLog.record('JUMP', targetKey, { jumpsLeft: actor.jumpsLeft });
    } else if (move === 'harisen') {
      if (now - actor.harisenSwingAt < 380) return;
      const dir = foe.body.position.x >= actor.body.position.x ? 1 : -1;
      actor.facing = dir;
      actor.harisenSwingAt = now;
      actor.harisenDidHit = false;
      Matter.Body.setVelocity(actor.body, {
        x: actor.body.velocity.x * 0.5 + dir * 4.2,
        y: Math.min(actor.body.velocity.y, -2.5)
      });
      playSE('cursor', 0.78);
      this.commandLog.record('HARISEN', targetKey, { dir });

      // スイートスポット判定（前方の長いリーチ：178px）
      const dx = (foe.body.position.x - actor.body.position.x) * dir;
      const dy = Math.abs(foe.body.position.y - actor.body.position.y);
      if (dx >= -24 && dx <= 182 && dy <= 108) {
        actor.harisenDidHit = true;
        this.inflictHit(actor, foe, now, 'harisen');
      }
    } else if (move === 'kick') {
      if (now - actor.dropKickAt < 520) return;
      const dir = foe.body.position.x >= actor.body.position.x ? 1 : -1;
      actor.facing = dir;
      actor.dropKickAt = now;
      actor.dropKickActiveUntil = now + 400;
      const kickVx = 12.2 + (spdStat / 100) * 4.8;
      const kickSpin = 0.24 + (spinStat / 100) * 0.24;
      Matter.Body.setVelocity(actor.body, { x: dir * kickVx, y: -6.8 });
      Matter.Body.setAngularVelocity(actor.body, dir * kickSpin);
      actor.grounded = false;
      playSE('bumper', 0.86);
      this.spawnBurst(actor.body.position.x - dir * 24, actor.body.position.y, '#ff9f1c', 10);
      announceAction('dropkick', '顔面ドロップキックゥ！', { minGapMs: 900 });
      this.commandLog.record('KICK', targetKey, { dir });
    }
  }

  onNetworkAction(data) {
    if (data.kind === 'rag_move') this.applyMove(data.actor, data.move);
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

  sendAndApply(move) {
    this.applyMove(this.myKey, move);
    if (this.isOnline) this.net.send({ kind: 'rag_move', actor: this.myKey, move });
  }

  moveLeft() { this.sendAndApply('left'); }
  moveRight() { this.sendAndApply('right'); }
  jump() { this.sendAndApply('jump'); }
  jumpLeft() { this.sendAndApply('left'); this.sendAndApply('jump'); }
  jumpRight() { this.sendAndApply('right'); this.sendAndApply('jump'); }
  harisenSlap() { this.sendAndApply('harisen'); }
  dropKick() { this.sendAndApply('kick'); }

  local2PMove(move) {
    if (!this.isLocal2P) return;
    if (move === 'up') this.applyMove('p2', 'jump');
    else this.applyMove('p2', move);
  }

  resetPositionsForNextRound() {
    const resetF = (f, x, facing) => {
      f.damage = 0;
      f.hurtUntil = 0;
      f.comboCount = 0;
      f.jumpsLeft = 2;
      f.grounded = false;
      f.facing = facing;
      f.dropKickActiveUntil = 0;
      Matter.Body.setPosition(f.body, { x, y: FLOOR_Y - 125 });
      Matter.Body.setVelocity(f.body, { x: 0, y: 0 });
      Matter.Body.setAngle(f.body, 0);
      Matter.Body.setAngularVelocity(f.body, 0);
    };
    this.currentRound++;
    this.moveInput.p1 = 0;
    this.moveInput.p2 = 0;
    resetF(this.p1, WORLD_CENTER_X - 150, 1);
    resetF(this.p2, WORLD_CENTER_X + 150, -1);
    this.roundCutin = { text: `ROUND ${this.currentRound}`, born: performance.now(), dur: 980 };
    this.syncDynamicBgm();
    playSE('gong_start', 0.88);
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    this.callbacks.onTurn('巨大ハリセン＆ドロップキックで場外へ張り飛ばせ！');
  }

  updateCpuAI(now) {
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished || now < this.roundPauseUntil) return;
    const cpu = this.p2;
    const foe = this.p1;
    const cx = cpu.body.position.x;
    const cy = cpu.body.position.y;
    const fx = foe.body.position.x;
    const fy = foe.body.position.y;

    // 場外へ落ちそうなら最優先でリング中央へ2段ジャンプ復帰！
    const edgeL = WORLD_CENTER_X - FLOOR_W / 2 + 24;
    const edgeR = WORLD_CENTER_X + FLOOR_W / 2 - 24;
    if (cx < edgeL || cx > edgeR || cy > FLOOR_Y - 10) {
      this.moveInput.p2 = cx < WORLD_CENTER_X ? 1 : -1;
      if (cy > FLOOR_Y - 85 && cpu.body.velocity.y > 0.8 && cpu.jumpsLeft > 0) {
        this.applyMove('p2', 'jump');
      }
      return;
    }

    if (now < this.aiState.nextDecisionAt) return;
    this.aiState.nextDecisionAt = now + 260 + Math.random() * 240;

    const dx = fx - cx;
    const absDx = Math.abs(dx);
    const dy = fy - cy;

    if (absDx > 138) {
      this.moveInput.p2 = dx > 0 ? 1 : -1;
    } else if (absDx < 62) {
      this.moveInput.p2 = dx > 0 ? -1 : 1;
    } else {
      this.moveInput.p2 = 0;
    }

    if (dy < -80 && cpu.jumpsLeft > 0 && Math.random() < 0.55) {
      this.applyMove('p2', 'jump');
    } else if (absDx <= 168 && Math.abs(dy) <= 95 && Math.random() < 0.62) {
      this.applyMove('p2', 'harisen');
    } else if (absDx > 120 && absDx < 270 && Math.random() < 0.34) {
      this.applyMove('p2', 'kick');
    }
  }

  updateContinuousControl(now) {
    const isIce = this.stageMode === 'ice';
    for (const key of ['p1', 'p2']) {
      const dir = this.moveInput[key];
      const f = key === 'p1' ? this.p1 : this.p2;
      const spdStat = f.fighter?.stats?.speed || 60;
      const maxSpd = 6.2 + (spdStat / 100) * 2.6;
      const accel = f.grounded ? (isIce ? 0.24 : 0.72) : 0.42;

      if (dir !== 0 && now >= f.hurtUntil - 500) {
        f.facing = dir;
        const targetVx = dir * maxSpd;
        const curVx = f.body.velocity.x;
        const nextVx = curVx + Math.max(-accel, Math.min(accel, targetVx - curVx));
        Matter.Body.setVelocity(f.body, { x: nextVx, y: f.body.velocity.y });
      } else if (f.grounded && !isIce && now >= f.hurtUntil - 300) {
        Matter.Body.setVelocity(f.body, { x: f.body.velocity.x * 0.86, y: f.body.velocity.y });
      }

      // 接地判定の安全チェック（足場から離れたら grounded = false）
      const onMainX = Math.abs(f.body.position.x - WORLD_CENTER_X) <= FLOOR_W / 2 + 26;
      const nearMainY = Math.abs(f.body.bounds.max.y - FLOOR_Y) <= 18;
      let onPlat = false;
      for (const pb of this.platforms) {
        const sp = pb.platSpec;
        if (Math.abs(f.body.position.x - sp.x) <= sp.w / 2 + 20 && Math.abs(f.body.bounds.max.y - sp.y) <= 18) {
          onPlat = true;
          break;
        }
      }
      if (!((onMainX && nearMainY) || onPlat)) {
        f.grounded = false;
      } else if (f.body.velocity.y >= -0.6) {
        f.grounded = true;
        f.jumpsLeft = 2;
      }

      // 姿勢復元バネ（被弾直後は回転させ、普段はポップに立ち直る）
      const restore = now < f.hurtUntil ? 0.008 : (f.grounded ? 0.09 : 0.032);
      const dampedAngVel = f.body.angularVelocity * (f.grounded ? 0.78 : 0.94) - f.body.angle * restore;
      Matter.Body.setAngularVelocity(f.body, dampedAngVel);

      // ドロップキック＆吹っ飛び時の残像トレイル
      const spd = Matter.Body.getSpeed(f.body);
      if ((now < f.dropKickActiveUntil || spd >= 11.5) && Math.random() < 0.55) {
        this.trails.push({
          fighter: f.fighter,
          x: f.body.position.x,
          y: f.body.position.y,
          angle: f.body.angle,
          born: now,
          dur: 170
        });
      }
    }

    // 2段足場のすり抜け制御（下から飛び上がる時だけ接触センサー化！）
    if (this.platforms.length > 0) {
      for (const pb of this.platforms) {
        const sp = pb.platSpec;
        const anyRisingThrough = [this.p1, this.p2].some((f) => {
          const nearX = Math.abs(f.body.position.x - sp.x) <= sp.w / 2 + 42;
          return nearX && (f.body.velocity.y < -1.0 || f.body.bounds.max.y > sp.y + 14);
        });
        pb.isSensor = anyRisingThrough;
      }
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

      if (!this.readyLocked && !this.finished && now >= this.roundPauseUntil && now >= this.hitStopUntil) {
        this.physicsAccum += dt;
        let sub = 0;
        while (this.physicsAccum >= FIXED_DT && sub < 3) {
          this.updateCpuAI(now);
          this.updateContinuousControl(now);
          Matter.Engine.update(this.engine, FIXED_DT);
          this.checkBlastKO(now);
          this.physicsAccum -= FIXED_DT;
          sub++;
          if (this.finished || now < this.roundPauseUntil) break;
        }
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  checkBlastKO(now) {
    if (this.finished || now < this.roundPauseUntil) return;
    const outOfBounds = (f) => {
      const { x, y } = f.body.position;
      return x < BLAST_LEFT || x > BLAST_RIGHT || y < BLAST_TOP || y > BLAST_BOTTOM;
    };
    const p1Out = outOfBounds(this.p1);
    const p2Out = outOfBounds(this.p2);
    if (!p1Out && !p2Out) return;

    const p1Scored = p2Out;
    const loser = p1Scored ? this.p2 : this.p1;
    if (p1Scored) this.p1Wins++;
    else this.p2Wins++;

    // スマブラ風 場外バースト花火ビーム演出
    const lx = Math.max(20, Math.min(WORLD_W - 20, loser.body.position.x));
    const ly = Math.max(20, Math.min(WORLD_H - 20, loser.body.position.y));
    const inAng = Math.atan2(WORLD_H * 0.45 - ly, WORLD_CENTER_X - lx);
    this.koBlast = {
      x: lx,
      y: ly,
      ang: inAng,
      col: p1Scored ? '#ff2d78' : '#00b4ff',
      born: now,
      dur: 720
    };
    this.camShake?.add(0.88, Math.cos(inAng), Math.sin(inAng), 14);
    this.spawnBurst(lx, ly, '#ffe047', 22);
    this.spawnBurst(lx, ly, this.koBlast.col, 16);

    if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
      this.finished = true;
      setBgmIntensity('normal');
      this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
      const p1Won = this.p1Wins >= this.targetWins;
      const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
      this.callbacks.onHighlight?.('climax', '③ 巨大ハリセンで場外へ吹っ飛びKO!!', 500);
      // 決着時は全ゲーム共通「FINISH!!」演出＋ゴングへ即引き継ぎ！
      this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
    } else {
      playSE('hit_heavy', 0.96);
      playSE('cheer_round', 0.86);
      const scorer = p1Scored ? this.p1Name : this.p2Name;
      announceAction('rag_round', `${scorer}が1本先取だァ！\n次いくゾォ！`);
      this.roundPauseUntil = now + 1250;
      this.roundTimer = setTimeout(() => {
        if (!this.finished && this.running) this.resetPositionsForNextRound();
      }, 1180);
    }
  }

  getMatchResultSummary() {
    const h1 = this.harisenHitsCount.p1;
    const h2 = this.harisenHitsCount.p2;
    const topName = h1 >= h2 ? this.p1Name : this.p2Name;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      turnMode: 'turn',
      funnyAward: `漫才ハリセンツッコミ王：${topName}（顔面スパーン命中 ${Math.max(h1, h2)}発）`,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  computeViewLayout() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(300, Math.round(rect.width || window.innerWidth || 720));
    const cssH = Math.max(280, Math.round(rect.height || window.innerHeight || 600));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const isCompact = cssW < 720;
    const hudTopY = isCompact ? 40 : 12;
    const hudCardH = isCompact ? 62 : 70;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 10 : 12);

    const playH = Math.max(180, cssH - hudSafeBottomPx);
    const scaleX = cssW / (isCompact ? 680 : WORLD_W);
    const scaleY = playH / (WORLD_H - 95);
    const scale = Math.min(scaleX, scaleY);
    const originX = cssW / 2 - WORLD_CENTER_X * scale;
    const originY = hudSafeBottomPx + (playH - (WORLD_H - 120) * scale) * 0.5 - 42 * scale;

    return { cssW, cssH, dpr, isCompact, hudTopY, hudCardH, hudSafeBottomPx, scale, originX, originY };
  }

  drawFighter(ctx, f, now) {
    const { x, y } = f.body.position;

    // 巨大ハリセン：ゴム腕伸縮＋大型ハリセンスワイプ軌跡
    const swingAge = now - (f.harisenSwingAt || 0);
    if (swingAge >= 0 && swingAge < 340) {
      const p = Math.sin((swingAge / 340) * Math.PI);
      const reach = 38 + p * 116;
      ctx.save();
      ctx.translate(x, y - 6);
      ctx.scale(f.facing, 1);

      // スワイプ風圧アーク
      ctx.strokeStyle = f.owner === 'p1' ? 'rgba(0, 180, 255, 0.45)' : 'rgba(255, 45, 120, 0.45)';
      ctx.lineWidth = 10 * p;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(reach * 0.6, 0, 56, -0.85, 0.85);
      ctx.stroke();

      // 伸びるゴム腕
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 13;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(reach, 0); ctx.stroke();
      ctx.strokeStyle = f.owner === 'p1' ? '#39c5ff' : '#ff5e8e';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(reach, 0); ctx.stroke();

      // 巨大紙ハリセン本体
      ctx.translate(reach, 0);
      ctx.rotate((1 - p) * -0.58 + 0.14);
      ctx.fillStyle = '#fffdf5';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(74, -34); ctx.lineTo(74, 34); ctx.lineTo(0, 11);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#d4a373';
      ctx.lineWidth = 2.4;
      for (const fy of [-18, -6, 6, 18]) {
        ctx.beginPath(); ctx.moveTo(6, fy * 0.28); ctx.lineTo(70, fy); ctx.stroke();
      }
      ctx.restore();
    }

    // キャラ本体（実写切り抜きスプライト＋ぷよ伸縮＋ダメージ変顔＆タンコブ！）
    ctx.save();
    ctx.translate(x, y);
    const sqAge = now - (f.squashAt || 0);
    if (sqAge >= 0 && sqAge < 360) {
      const st = sqAge / 360;
      const wave = Math.exp(-st * 4.8) * Math.cos(st * Math.PI * 3.5) * 0.34 * (f.squashDir || 1);
      ctx.scale(Math.max(0.65, 1 + wave), Math.max(0.65, 1 - wave));
    }
    ctx.rotate(f.body.angle);

    const isHurt = now < f.hurtUntil;
    const hasHurt = Boolean(f.fighter.hurtDataUrl || f.fighter.hurtImg || f.fighter.hurtCanvas);
    const sprite = getFighterDrawable(f.fighter, isHurt && hasHurt);
    const half = FIGHTER_DRAW_SIZE * 0.52;
    if (sprite) {
      ctx.drawImage(
        sprite,
        -half + (f.spriteOffsetX || 0),
        -half + (f.spriteOffsetY || 0),
        half * 2,
        half * 2
      );
    }

    if (isHurt && !f.fighter.isSilhouetteMasked) {
      ctx.fillStyle = '#ff8fab';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.arc(8, -half * 0.78, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(4, -half * 0.78 - 4); ctx.lineTo(12, -half * 0.78 + 4);
      ctx.moveTo(12, -half * 0.78 - 4); ctx.lineTo(4, -half * 0.78 + 4);
      ctx.stroke();

      ctx.fillStyle = '#ff1e42';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(-18, -14, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();

    // 頭上ミニ識別マーカー（1P青▽ / 2Pピンク▽：視認性UP、名前＆％は上部HUDに集約してスッキリ！）
    const appSt = getAppSettings();
    const tagCol = f.owner === 'p1' ? '#00b4ff' : '#ff2d78';
    const tagY = y - half - 14;
    ctx.save();
    ctx.translate(x, tagY);
    ctx.fillStyle = tagCol;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(10, -10);
    ctx.lineTo(0, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (appSt.colorblindAssist) {
      ctx.font = '900 13px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.5;
      const sym = f.owner === 'p1' ? '★' : '◆';
      ctx.strokeText(sym, 0, -14);
      ctx.fillText(sym, 0, -14);
    }
    ctx.restore();
  }

  drawOffscreenIndicator(ctx, f, view, now) {
    const sx = view.originX + f.body.position.x * view.scale;
    const sy = view.originY + f.body.position.y * view.scale;
    const pad = 28;
    const minY = view.hudSafeBottomPx + pad;
    const maxY = view.cssH - pad;
    const minX = pad;
    const maxX = view.cssW - pad;

    if (sx >= minX - 18 && sx <= maxX + 18 && sy >= minY - 18 && sy <= maxY + 18) return;

    const ix = Math.max(minX, Math.min(maxX, sx));
    const iy = Math.max(minY, Math.min(maxY, sy));
    const ang = Math.atan2(sy - iy, sx - ix);
    const col = f.owner === 'p1' ? '#00b4ff' : '#ff2d78';
    const r = view.isCompact ? 22 : 26;

    ctx.save();
    ctx.translate(ix, iy);
    // 外向き矢印ポインタ
    ctx.save();
    ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(r + 12, 0);
    ctx.lineTo(r - 2, -9);
    ctx.lineTo(r - 2, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 虫眼鏡まる枠＋顔アイコン
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const sprite = getFighterDrawable(f.fighter, now < f.hurtUntil);
    if (sprite) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(sprite, -(r - 2), -(r - 2), (r - 2) * 2, (r - 2) * 2);
      ctx.restore();
    }
    ctx.restore();
  }

  drawArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    const cardW = isCompact
      ? Math.min(144, Math.floor((cssW - 96) / 2))
      : Math.min(264, Math.floor((cssW - 340) / 2));
    // PC版では右上の「設定」ボタン（幅約84px）と絶対被らないよう左右対称マージンを確保！
    const leftX = isCompact ? 8 : Math.max(96, Math.floor(cssW * 0.085));
    const rightX = cssW - leftX - cardW;

    const drawSideCard = (x, f, dispName, wins, isP1) => {
      const accent = isP1 ? '#00b4ff' : '#ff2d78';
      const gradEnd = isP1 ? '#0077cc' : '#c81458';
      ctx.save();
      const grad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudCardH);
      grad.addColorStop(0, accent);
      grad.addColorStop(1, gradEnd);

      ctx.fillStyle = grad;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(x, hudTopY, cardW, hudCardH, 14);
      ctx.fill();
      ctx.stroke();

      // サムネアイコン枠
      const avSz = isCompact ? 38 : 48;
      const avX = isP1 ? x + 7 : x + cardW - avSz - 7;
      const avY = hudTopY + (hudCardH - avSz) / 2;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(avX, avY, avSz, avSz, 9);
      ctx.fill();
      ctx.stroke();
      const sprite = getFighterDrawable(f.fighter, now < f.hurtUntil);
      if (sprite) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(avX + 2, avY + 2, avSz - 4, avSz - 4, 7);
        ctx.clip();
        ctx.drawImage(sprite, avX + 2, avY + 2, avSz - 4, avSz - 4);
        ctx.restore();
      }

      // テキスト領域（上段：名前＆勝利星★／下段：大迫力ダメージ％）
      const textX = isP1 ? avX + avSz + 7 : x + 7;
      const textW = cardW - avSz - 20;

      const labelName = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 11.5 : 14}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.5;
      const nameDrawX = isP1 ? textX : textX + textW;
      ctx.strokeText(labelName, nameDrawX, hudTopY + (isCompact ? 18 : 21), textW);
      ctx.fillText(labelName, nameDrawX, hudTopY + (isCompact ? 18 : 21), textW);

      // 勝利数★マーク
      const starR = isCompact ? 6.5 : 8;
      const starGap = isCompact ? 15 : 19;
      const starY = hudTopY + (isCompact ? 33 : 38);
      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? textX + starR + i * starGap
          : textX + textW - starR - (this.targetWins - 1 - i) * starGap;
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
        ctx.fillStyle = filled ? '#ffe047' : 'rgba(20, 11, 46, 0.45)';
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // ダメージ％（段階色＋弾性ポップ）
      const dmg = Math.round(f.damage || 0);
      let popSc = 1.0;
      if (f.dmgPopAt > 0 && !appSt.reduceFlash) {
        const age = (now - f.dmgPopAt) / 340;
        if (age >= 0 && age < 1) popSc = 1 + (1 - EASINGS.easeOutElastic(age)) * 0.36;
      }
      const pctCol = dmg >= 100
        ? (appSt.reduceFlash ? '#ff5470' : `rgb(255, ${Math.round(52 + 80 * (0.5 + 0.5 * Math.sin(now * 0.01)))}, 88)`)
        : (dmg >= 50 ? '#ffe047' : '#ffffff');
      const pctX = isP1 ? textX + textW : textX;
      ctx.save();
      ctx.translate(pctX, hudTopY + hudCardH - (isCompact ? 11 : 13));
      ctx.scale(popSc, popSc);
      ctx.font = `900 ${isCompact ? 22 : 28}px "Lilita One", sans-serif`;
      ctx.textAlign = isP1 ? 'right' : 'left';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 5;
      ctx.fillStyle = pctCol;
      ctx.strokeText(`${dmg}%`, 0, 0);
      ctx.fillText(`${dmg}%`, 0, 0);
      ctx.restore();

      ctx.restore();
    };

    drawSideCard(leftX, this.p1, this.p1Name, this.p1Wins, true);
    drawSideCard(rightX, this.p2, this.p2Name, this.p2Wins, false);

    // 中央 ROUND バッジ（絵文字ゼロ・被りゼロ！）
    const badgeW = isCompact ? 76 : 112;
    const badgeH = isCompact ? 34 : 42;
    const bx = cssW / 2 - badgeW / 2;
    const by = hudTopY + (hudCardH - badgeH) / 2;
    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bx, by, badgeW, badgeH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = `900 ${isCompact ? 15 : 20}px "Luckiest Guy", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`R${this.currentRound}`, cssW / 2, by + badgeH / 2 + 1);
    ctx.restore();
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ctx = this.ctx;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. 全面カバー背景（余白ゼロ！）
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
    // 氷リング時は淡いアイスヴェールを追加
    if (this.stageMode === 'ice') {
      ctx.fillStyle = 'rgba(180, 238, 255, 0.24)';
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    ctx.restore();

    // 2. ワールド座標系（カメラシェイク込み）
    ctx.save();
    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    this._shakeLegacy = 0;

    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    // メインリング台座描画
    const isIce = this.stageMode === 'ice';
    const fx = WORLD_CENTER_X - FLOOR_W / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(28, 16, 59, 0.25)';
    ctx.beginPath();
    ctx.roundRect(fx + 6, FLOOR_Y + 10, FLOOR_W, FLOOR_H, 20);
    ctx.fill();

    ctx.fillStyle = isIce ? '#56cfe1' : '#ff5d8f';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(fx, FLOOR_Y, FLOOR_W, FLOOR_H, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isIce ? '#e0fbff' : '#ffe047';
    ctx.beginPath();
    ctx.roundRect(fx + 4, FLOOR_Y + 3, FLOOR_W - 8, 22, 14);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 2段足場（platformsモード時）
    for (const pb of this.platforms) {
      const sp = pb.platSpec;
      ctx.save();
      ctx.fillStyle = '#00b4ff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.roundRect(sp.x - sp.w / 2, sp.y, sp.w, sp.h, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(sp.x - sp.w / 2 + 8, sp.y + 3, sp.w - 16, 6, 4);
      ctx.fill();
      ctx.restore();
    }

    // 残像トレイル描画
    this.trails = this.trails.filter((t) => now - t.born < t.dur);
    for (const tr of this.trails) {
      const p = (now - tr.born) / tr.dur;
      const sprite = getFighterDrawable(tr.fighter, false);
      if (!sprite) continue;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.34;
      ctx.translate(tr.x, tr.y);
      ctx.rotate(tr.angle);
      ctx.drawImage(sprite, -52, -52, 104, 104);
      ctx.restore();
    }

    // キャラ描画
    this.drawFighter(ctx, this.p1, now);
    this.drawFighter(ctx, this.p2, now);

    // 衝突VFX＆パーティクル
    this.flashes = this.flashes.filter((f) => now - f.born < 300);
    for (const fl of this.flashes) {
      if (this.hitFlashImg.complete && this.hitFlashImg.naturalWidth >= 2048) {
        const fi = Math.max(0, Math.min(7, Math.floor(((now - fl.born) / 300) * 8)));
        const sz = fl.size || 156;
        ctx.drawImage(this.hitFlashImg, fi * 256, 0, 256, 256, fl.x - sz / 2, fl.y - sz / 2, sz, sz);
      }
    }

    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.22;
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

    // 場外KOバースト花火ビーム
    if (this.koBlast) {
      const el = now - this.koBlast.born;
      if (el < this.koBlast.dur) {
        const p = el / this.koBlast.dur;
        ctx.save();
        ctx.translate(this.koBlast.x, this.koBlast.y);
        ctx.rotate(this.koBlast.ang);
        ctx.globalAlpha = Math.max(0, 1 - p);
        const beamLen = 140 + p * 360;
        const beamW = 90 * (1 - p * 0.45);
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

    // 激突一言吹き出し（1つ限定表示で絶対非重複！）
    this.balloons = this.balloons.filter((b) => now - b.born < (b.dur || 1200));
    for (const b of this.balloons) {
      const sp = b.owner === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(120, Math.min(WORLD_W - 120, sp.body.position.x));
      const by = Math.max(80, sp.body.position.y - 102);
      ctx.save();
      ctx.translate(bx, by);
      ctx.font = '800 16px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(220, Math.max(96, ctx.measureText(b.text).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -20, tw, 40, 20); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1, tw - 18);
      ctx.restore();
    }

    // リアクションスタンプ吹き出し（文章のみ表示）
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    for (const b of this.emoteBubbles) {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const target = b.actor === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(115, Math.min(WORLD_W - 115, target.body.position.x));
      const by = Math.max(76, target.body.position.y - 124 - Math.min(18, p * 26));
      const col = b.actor === 'p1' ? '#0088ff' : '#ff2d78';
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 18px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(210, Math.max(82, ctx.measureText(b.text).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -21, tw, 42, 21); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1, tw - 18);
      ctx.restore();
    }

    ctx.restore();

    // 3. スクリーン座標系：画面外インジケーター（スマブラ虫眼鏡）＋上部コミックHUD＋ROUNDカットイン
    if (!this.finished) {
      this.drawOffscreenIndicator(ctx, this.p1, view, now);
      this.drawOffscreenIndicator(ctx, this.p2, view, now);
    }
    this.drawArcadeHUD(ctx, view, now);

    if (this.roundCutin) {
      const el = now - this.roundCutin.born;
      if (el < this.roundCutin.dur) {
        const p = el / this.roundCutin.dur;
        const alpha = p < 0.2 ? p / 0.2 : (p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1);
        const bandY = Math.round(view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.45);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(20, 11, 46, 0.52)';
        ctx.fillRect(0, bandY - 36, view.cssW, 72);
        ctx.font = `900 ${view.isCompact ? 34 : 48}px "Luckiest Guy", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 8;
        ctx.fillStyle = '#ffe047';
        ctx.strokeText(this.roundCutin.text, view.cssW / 2, bandY + 2);
        ctx.fillText(this.roundCutin.text, view.cssW / 2, bandY + 2);
        ctx.restore();
      } else {
        this.roundCutin = null;
      }
    }

    battleShaderFX.renderFrom2D(this.canvas, now);
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    if (this.roundTimer) clearTimeout(this.roundTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
