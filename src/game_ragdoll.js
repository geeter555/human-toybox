import Matter from 'matter-js';
import { playSE, playComicFoley, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { TraumaCamera } from './juice.js';
import { battleShaderFX } from './fx_shader.js';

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

    this.targetWins = 2;
    this.p1Wins = 0;
    this.p2Wins = 0;
    this.readyLocked = true;
    this.finished = false;
    this.roundPauseUntil = 0;
    this.camShake = new TraumaCamera({ maxPx: 20, maxRot: 0.014, decayPerSec: 2.2 });
    this._shakeLegacy = 0;
    this.harisenHitsCount = { p1: 0, p2: 0 };
    this.balloons = [];
    this.emoteBubbles = [];
    this.flashes = [];
    this.roundTimer = null;
    this.cheerTimer = null;

    this.bgImg = new Image();
    this.bgImg.src = '/assets/ui/stage_ragdoll.jpg';
    this.hitFlashImg = new Image();
    this.hitFlashImg.src = '/assets/ui/vfx_impact_sheet.png';

    this.engine = Matter.Engine.create({ gravity: { x: 0, y: 0.86 } });
    this.stageFloor = Matter.Bodies.rectangle(360, 560, 488, 44, { isStatic: true, friction: 0.88 });
    Matter.Composite.add(this.engine.world, [this.stageFloor]);

    this.p1 = this.createRagdoll(235, 380, p1Fighter, '#39c5ff', 'p1');
    this.p2 = this.createRagdoll(485, 380, p2Fighter, '#ff5e8e', 'p2');

    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      ev.pairs.forEach((p) => {
        const oa = p.bodyA.owner, ob = p.bodyB.owner;
        if (oa && ob && oa !== ob) {
          const now = performance.now();
          if (now - (this.lastClash || 0) > 220) {
            this.lastClash = now;
            const s1 = Matter.Body.getSpeed(this.p1.torso);
            const s2 = Matter.Body.getSpeed(this.p2.torso);
            const attacker = s1 >= s2 ? this.p1 : this.p2;
            const victim = attacker === this.p1 ? this.p2 : this.p1;
            this.inflictRagdollHit(attacker, victim, now, false);
          }
        }
      });
    });
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.4 && this.camShake) this.camShake.addFromLegacyShake(v);
  }

  createRagdoll(x, y, fighter, limbCol, owner) {
    const tDens = 0.0018 + ((fighter.stats?.weight || 60) / 100) * 0.0016;
    const torso = Matter.Bodies.rectangle(x, y, 54, 78, { friction: 0.6, restitution: 0.42, density: tDens });
    const legL = Matter.Bodies.rectangle(x - 16, y + 60, 18, 48, { friction: 0.8, restitution: 0.4 });
    const legR = Matter.Bodies.rectangle(x + 16, y + 60, 18, 48, { friction: 0.8, restitution: 0.4 });
    const arm = Matter.Bodies.rectangle(x + (owner === 'p1' ? 36 : -36), y - 10, 48, 16, { restitution: 0.6 });
    [torso, legL, legR, arm].forEach((b) => { b.owner = owner; });

    const c1 = Matter.Constraint.create({ bodyA: torso, bodyB: legL, pointA: { x: -15, y: 36 }, pointB: { x: 0, y: -20 }, stiffness: 0.6, length: 4 });
    const c2 = Matter.Constraint.create({ bodyA: torso, bodyB: legR, pointA: { x: 15, y: 36 }, pointB: { x: 0, y: -20 }, stiffness: 0.6, length: 4 });
    const c3 = Matter.Constraint.create({ bodyA: torso, bodyB: arm, pointA: { x: 0, y: -18 }, pointB: { x: -18, y: 0 }, stiffness: 0.5, length: 4 });

    Matter.Composite.add(this.engine.world, [torso, legL, legR, arm, c1, c2, c3]);
    return {
      owner, torso, legL, legR, arm, fighter, limbCol,
      damage: 0, hurtUntil: 0, squashAt: 0, harisenSwingAt: 0,
      facing: owner === 'p1' ? 1 : -1
    };
  }

  inflictRagdollHit(attacker, victim, now, isHarisen) {
    playSE(isHarisen ? 'harisen' : 'hit_heavy', 0.96);
    this.shake = isHarisen ? 19 : 14;
    const atkPow = attacker.fighter?.stats?.power || 60;
    const defWgt = victim.fighter?.stats?.weight || 60;
    const dmgGain = Math.round((isHarisen ? 18 : 12) + (atkPow / 100) * 12);
    victim.damage = Math.min(300, victim.damage + dmgGain);
    victim.hurtUntil = now + 980;
    victim.squashAt = now;

    if (isHarisen) this.harisenHitsCount[attacker.owner]++;

    const weightResist = Math.max(0.65, 1.18 - (defWgt / 100) * 0.44);
    const boost = ((isHarisen ? 6.2 : 4.2) + victim.damage * 0.098) * weightResist;
    const dir = victim.torso.position.x >= attacker.torso.position.x ? 1 : -1;
    Matter.Body.setVelocity(victim.torso, { x: dir * boost, y: -boost * 0.82 });
    Matter.Body.setAngularVelocity(victim.torso, dir * 0.42);

    const mx = (attacker.torso.position.x + victim.torso.position.x) / 2;
    const my = (attacker.torso.position.y + victim.torso.position.y) / 2;
    this.flashes.push({ x: mx, y: my, born: now });

    const qAtk = sanitizeFighterQuips(attacker.fighter.quips, attacker.owner === 'p1' ? 0 : 1);
    const qDef = sanitizeFighterQuips(victim.fighter.quips, victim.owner === 'p1' ? 0 : 1);
    this.balloons = [
      { x: Math.max(115, Math.min(605, attacker.torso.position.x)), y: Math.max(95, attacker.torso.position.y - 92), text: `${qAtk.icon}「${qAtk.attack}」`, col: '#ff4d00', born: now },
      { x: Math.max(115, Math.min(605, victim.torso.position.x)), y: Math.max(95, victim.torso.position.y - 126), text: `💥「${qDef.hit}」`, col: '#0077ff', born: now }
    ];

    if (isHarisen) {
      battleShaderFX.triggerShockwave({ normX: mx / 720, normY: my / 720, strength: 0.95, chroma: 1.0, rainbow: 0.7, durationMs: 360 });
      announceAction('harisen_hit', '巨大ハリセン炸裂ゥ！スパーンと顔面直撃だァ！', { minGapMs: 650 });
    } else if (victim.damage >= 90) {
      announceAction('danger', '危険域ッ！次の一発で吹っ飛ぶゾォ！', { minGapMs: 700 });
    }
  }

  applyMove(targetKey, move) {
    const now = performance.now();
    if (this.readyLocked || this.finished || now < this.roundPauseUntil) return;
    const actor = targetKey === 'p1' ? this.p1 : this.p2;
    const foe = targetKey === 'p1' ? this.p2 : this.p1;
    const spdStat = actor.fighter?.stats?.speed || 60;
    const spinStat = actor.fighter?.stats?.spin || 60;
    const hopX = 6.5 + (spdStat / 100) * 3.0;

    if (move === 'left') {
      actor.facing = -1;
      Matter.Body.setVelocity(actor.torso, { x: -hopX, y: -12.2 });
      Matter.Body.setAngularVelocity(actor.torso, -0.18);
      playSE('pop', 0.65);
    } else if (move === 'right') {
      actor.facing = 1;
      Matter.Body.setVelocity(actor.torso, { x: hopX, y: -12.2 });
      Matter.Body.setAngularVelocity(actor.torso, 0.18);
      playSE('pop', 0.65);
    } else if (move === 'harisen') {
      if (now - actor.harisenSwingAt < 420) return;
      const dir = foe.torso.position.x >= actor.torso.position.x ? 1 : -1;
      actor.facing = dir;
      actor.harisenSwingAt = now;
      Matter.Body.setVelocity(actor.torso, { x: dir * 5.2, y: -5.5 });
      playSE('cursor', 0.75);
      const dist = Math.hypot(foe.torso.position.x - actor.torso.position.x, foe.torso.position.y - actor.torso.position.y);
      if (dist <= 172) {
        this.inflictRagdollHit(actor, foe, now, true);
      }
    } else if (move === 'kick') {
      const dir = foe.torso.position.x >= actor.torso.position.x ? 1 : -1;
      actor.facing = dir;
      const kickVx = 13.0 + (spdStat / 100) * 5.4;
      const kickSpin = 0.28 + (spinStat / 100) * 0.30;
      Matter.Body.setVelocity(actor.torso, { x: dir * kickVx, y: -11.0 });
      Matter.Body.setAngularVelocity(actor.torso, dir * kickSpin);
      playSE('bumper', 0.85);
      announceAction('dropkick', '顔面ドロップキックゥ！', { minGapMs: 850 });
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

  jumpLeft() { this.sendAndApply('left'); }
  jumpRight() { this.sendAndApply('right'); }
  harisenSlap() { this.sendAndApply('harisen'); }
  dropKick() { this.sendAndApply('kick'); }

  local2PMove(move) {
    if (this.isLocal2P) this.applyMove('p2', move);
  }

  resetPositionsForNextRound() {
    const resetDoll = (d, x) => {
      d.damage = 0;
      d.hurtUntil = 0;
      Matter.Body.setPosition(d.torso, { x, y: 360 });
      Matter.Body.setVelocity(d.torso, { x: 0, y: 0 });
      Matter.Body.setAngle(d.torso, 0);
      Matter.Body.setAngularVelocity(d.torso, 0);
      Matter.Body.setPosition(d.legL, { x: x - 16, y: 420 });
      Matter.Body.setPosition(d.legR, { x: x + 16, y: 420 });
      Matter.Body.setPosition(d.arm, { x: x + 28, y: 350 });
    };
    resetDoll(this.p1, 235);
    resetDoll(this.p2, 485);
    playSE('gong_start', 0.9);
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.callbacks.onTurn('💥巨大ハリセン（F/ボタン）とドロップキック（Space）で2本先取だワン！');
    if (!this.isOnline && !this.isLocal2P) {
      this.aiTimer = setInterval(() => {
        if (this.finished || !this.running || this.readyLocked || performance.now() < this.roundPauseUntil) return;
        const dist = Math.abs(this.p2.torso.position.x - this.p1.torso.position.x);
        if (dist < 165 && Math.random() < 0.65) {
          this.applyMove('p2', 'harisen');
        } else if (Math.random() < 0.42) {
          this.applyMove('p2', 'kick');
        } else {
          this.applyMove('p2', this.p2.torso.position.x > 360 ? 'left' : 'right');
        }
      }, 780);
    }
  }

  start() {
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.readyLocked && !this.finished && now >= this.roundPauseUntil) {
        Matter.Engine.update(this.engine, 16.66);
        [this.p1.torso, this.p2.torso].forEach((t) => {
          Matter.Body.setAngularVelocity(t, t.angularVelocity - t.angle * 0.016);
        });
        this.checkFall(now);
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  checkFall(now) {
    if (this.finished || now < this.roundPauseUntil) return;
    if (this.p1.torso.position.y > 690 || this.p2.torso.position.y > 690) {
      const p1Scored = this.p2.torso.position.y > 690;
      if (p1Scored) this.p1Wins++;
      else this.p2Wins++;

      if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
        this.finished = true;
        playSE('gong_end', 0.95);
        const p1Won = this.p1Wins >= this.targetWins;
        const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
        this.cheerTimer = setTimeout(() => {
          if (this.running) playSE(didIWin ? 'cheer_win' : 'clap_lose', 0.9);
        }, 260);
        this.callbacks.onHighlight?.('climax', '③ 巨大ハリセンで場外へ吹っ飛びKO!!', 500);
        this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
      } else {
        playSE('cheer_round', 0.85);
        const scorer = p1Scored ? this.p1Name : this.p2Name;
        announceAction('rag_round', `${scorer}が1本先取だァ！次いくゾォ！`);
        this.roundPauseUntil = now + 1300;
        this.roundTimer = setTimeout(() => {
          if (!this.finished && this.running) this.resetPositionsForNextRound();
        }, 1250);
      }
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
      funnyAward: `💥 漫才ハリセンツッコミ王：${topName}（顔面スパーン命中 ${Math.max(h1, h2)}発）`,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  drawDoll(ctx, d, dispName, now) {
    ctx.fillStyle = d.limbCol;
    ctx.strokeStyle = '#160d2e';
    ctx.lineWidth = 4;
    [d.legL, d.legR, d.arm].forEach((part) => {
      ctx.beginPath();
      part.vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    const swingAge = now - (d.harisenSwingAt || 0);
    if (swingAge >= 0 && swingAge < 340) {
      const p = Math.sin((swingAge / 340) * Math.PI);
      const reach = 36 + p * 108;
      ctx.save();
      ctx.translate(d.torso.position.x, d.torso.position.y - 8);
      ctx.scale(d.facing, 1);
      ctx.strokeStyle = '#1c103b'; ctx.lineWidth = 11;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(reach, 0); ctx.stroke();
      ctx.strokeStyle = d.limbCol; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(reach, 0); ctx.stroke();
      ctx.translate(reach, 0);
      ctx.rotate((1 - p) * -0.5);
      ctx.fillStyle = '#fffdf5';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(66, -28); ctx.lineTo(66, 28); ctx.lineTo(0, 10);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#d4a373'; ctx.lineWidth = 2;
      for (const fy of [-14, 0, 14]) {
        ctx.beginPath(); ctx.moveTo(4, fy * 0.3); ctx.lineTo(62, fy); ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(d.torso.position.x, d.torso.position.y);
    const sqAge = now - (d.squashAt || 0);
    if (sqAge >= 0 && sqAge < 420) {
      const w = Math.exp(-(sqAge / 420) * 4.4) * Math.cos((sqAge / 420) * Math.PI * 3.8) * 0.50;
      ctx.scale(1 - w, 1 + w);
    }
    ctx.rotate(d.torso.angle);
    const isHurt = now < d.hurtUntil;
    const hasHurt = Boolean(d.fighter.hurtDataUrl || d.fighter.hurtImg || d.fighter.hurtCanvas);
    const sprite = getFighterDrawable(d.fighter, isHurt && hasHurt);
    if (sprite) ctx.drawImage(sprite, -58, -62, 116, 124);

    if (isHurt && !d.fighter.isSilhouetteMasked) {
      ctx.fillStyle = '#ff8fab';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(8, -52, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff1e42';
      ctx.beginPath(); ctx.arc(-18, -16, 5, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💫', Math.cos(now * 0.014) * 32, -62);
      ctx.fillText('💦', -Math.cos(now * 0.014) * 32, -54);
    }
    ctx.restore();

    ctx.font = 'bold 18px Lilita One, "M PLUS Rounded 1c", sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#160d2e'; ctx.lineWidth = 5;
    ctx.fillStyle = d.damage >= 80 ? '#ff3864' : '#ffe047';
    const txt = `${dispName} ${d.damage}%`;
    ctx.strokeText(txt, d.torso.position.x, d.torso.position.y - 74);
    ctx.fillText(txt, d.torso.position.x, d.torso.position.y - 74);
  }

  render(now = 0) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale((this.canvas.width || 1080) / 720, (this.canvas.height || 1080) / 720);

    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(360 + camSample.x, 360 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-360, -360);
    }
    this._shakeLegacy = 0;
    ctx.clearRect(0, 0, 720, 720);
    if (this.bgImg.complete) ctx.drawImage(this.bgImg, 0, 0, 720, 720);

    ctx.save();
    ctx.fillStyle = '#ff7eb3';
    ctx.strokeStyle = '#241848';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.roundRect(116, 538, 488, 46, 20); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe047';
    ctx.beginPath(); ctx.roundRect(119, 538, 482, 28, 16); ctx.fill(); ctx.stroke();
    ctx.restore();

    this.drawDoll(ctx, this.p1, this.p1Name, now);
    this.drawDoll(ctx, this.p2, this.p2Name, now);

    this.flashes = this.flashes.filter((f) => now - f.born < 300);
    this.flashes.forEach((f) => {
      if (this.hitFlashImg.complete && this.hitFlashImg.naturalWidth >= 2048) {
        const fi = Math.max(0, Math.min(7, Math.floor(((now - f.born) / 300) * 8)));
        ctx.drawImage(this.hitFlashImg, fi * 256, 0, 256, 256, f.x - 82, f.y - 82, 164, 164);
      }
    });

    this.balloons = this.balloons.filter((b) => now - b.born < 1300);
    this.balloons.forEach((b) => {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.roundRect(-88, -17, 176, 34, 17); ctx.fill(); ctx.stroke();
      ctx.font = 'bold 13px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.fillText(b.text, 0, 5, 162);
      ctx.restore();
    });

    // リアクションスタンプ吹き出し（文章のみ表示）
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const target = b.actor === 'p1' ? this.p1 : this.p2;
      const bx = Math.max(96, Math.min(624, target.torso.position.x));
      const by = Math.max(90, Math.min(620, target.torso.position.y - 108 - Math.min(18, p * 26)));
      const col = b.actor === 'p1' ? '#0088ff' : '#ff2d78';
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 17px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(200, Math.max(76, ctx.measureText(b.text).width + 28));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -20, tw, 40, 20); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 1, tw - 18);
      ctx.restore();
    });

    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.roundRect(185, 14, 350, 44, 22); ctx.fill(); ctx.stroke();
    ctx.font = 'bold 18px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    ctx.fillText(`💥 ${this.p1Name} ${this.p1Wins} - ${this.p2Wins} ${this.p2Name} (2本先取)`, 360, 42, 330);
    ctx.restore();

    ctx.restore();
    battleShaderFX.renderFrom2D(this.canvas, now);
  }

  destroy() {
    this.running = false;
    battleShaderFX.clear();
    clearInterval(this.aiTimer);
    if (this.roundTimer) clearTimeout(this.roundTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
  }
}
