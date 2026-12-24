import Matter from 'matter-js';
import decomp from 'poly-decomp';
import { playSE, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';

Matter.Common.setDecomp(decomp);

export class KumitaisoBridgeGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks;
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myLabel = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    this.p1Name = String(opts.p1Name || 'プレイヤー1').slice(0, 6);
    this.p2Name = String(opts.p2Name || (this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU')).slice(0, 6);

    this.readyLocked = true;
    this.finished = false;
    this.turnOwner = 'p1';
    this.waitingSettle = false;
    this.settleTimer = 0;
    this.lastDropper = 'p1';

    this.cursorX = 360;
    this.cursorAngle = 0;
    this.stackedHumans = [];
    this.balloons = [];
    this.shake = 0;
    this.windForce = 0;
    this.cpuTimer = null;
    this.finishTimer = null;
    this.cheerTimer = null;

    this.bgImg = new Image();
    this.bgImg.src = '/assets/ui/stage_bridge.jpg';

    this.engine = Matter.Engine.create({ gravity: { x: 0, y: 0.68 } });
    this.pedestal = Matter.Bodies.rectangle(360, 566, 268, 46, {
      isStatic: true,
      friction: 0.96,
      restitution: 0.04,
      label: 'pedestal'
    });
    Matter.Composite.add(this.engine.world, [this.pedestal]);

    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      const now = performance.now();
      ev.pairs.forEach((pair) => {
        const rootA = pair.bodyA.parent || pair.bodyA;
        const rootB = pair.bodyB.parent || pair.bodyB;
        const hum = rootA.isTowerHuman ? rootA : (rootB.isTowerHuman ? rootB : null);
        if (hum && !hum.landedOnce) {
          hum.landedOnce = true;
          hum.squashAt = now;
          playSE('glue', 0.85);
          this.shake = 5;
          const q = sanitizeFighterQuips(hum.fighter.quips, hum.owner === 'p1' ? 0 : 1);
          this.balloons.push({
            x: Math.max(130, Math.min(590, hum.position.x)),
            y: Math.max(100, hum.position.y - 54),
            text: `${q.icon}「${q.attack}」`,
            col: hum.owner === 'p1' ? '#0077ff' : '#e0115f',
            born: now
          });
        }
      });
    });

    this.bindInput();
  }

  canIControlNow() {
    if (this.readyLocked || this.finished || this.waitingSettle) return false;
    if (this.isLocal2P) return true;
    if (this.isOnline) return this.turnOwner === this.myLabel;
    return this.turnOwner === 'p1';
  }

  rotateLeft() {
    if (!this.canIControlNow()) return;
    this.cursorAngle -= 0.32;
    playSE('cursor', 0.7);
  }

  rotateRight() {
    if (!this.canIControlNow()) return;
    this.cursorAngle += 0.32;
    playSE('cursor', 0.7);
  }

  moveLeft() {
    if (!this.canIControlNow()) return;
    this.cursorX = Math.max(195, this.cursorX - 24);
    playSE('cursor', 0.65);
  }

  moveRight() {
    if (!this.canIControlNow()) return;
    this.cursorX = Math.min(525, this.cursorX + 24);
    playSE('cursor', 0.65);
  }

  dropCurrentHuman() {
    if (!this.canIControlNow()) return;
    const owner = this.turnOwner;
    this.spawnTowerHuman(this.cursorX, this.cursorAngle, owner);
    if (this.isOnline) {
      this.net.send({ kind: 'tower_drop', x: this.cursorX, angle: this.cursorAngle, owner });
    }
  }

  currentTurnFighter() {
    return this.turnOwner === 'p1' ? this.p1Fighter : this.p2Fighter;
  }

  getTopTowerY() {
    let minY = 535;
    this.stackedHumans.forEach((h) => {
      if (h.position.y < minY) minY = h.position.y;
    });
    return minY;
  }

  spawnTowerHuman(x, angle, ownerLabel) {
    const f = ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter;
    const dropY = Math.max(66, Math.min(130, this.getTopTowerY() - 105));
    const r = 46;
    const verts = f.hull.map((p) => ({ x: p.x * r, y: p.y * r }));
    const dens = 0.0011 + ((f.stats?.weight || 60) / 100) * 0.0014;
    let b = Matter.Bodies.fromVertices(x, dropY, [verts], {
      friction: 0.94,
      frictionStatic: 1.0,
      restitution: 0.04,
      frictionAir: 0.025,
      density: dens
    });
    if (!b) {
      b = Matter.Bodies.rectangle(x, dropY, 84, 48, { friction: 0.94, restitution: 0.04, density: dens });
    }
    Matter.Body.setAngle(b, angle);
    b.isTowerHuman = true;
    b.fighter = f;
    b.owner = ownerLabel;
    b.landedOnce = false;
    b.squashAt = 0;

    this.stackedHumans.push(b);
    Matter.Composite.add(this.engine.world, b);

    this.lastDropper = ownerLabel;
    this.waitingSettle = true;
    this.settleTimer = performance.now();

    playSE('pop', 0.85);
    const whoName = ownerLabel === 'p1' ? this.p1Name : this.p2Name;
    announceAction('bridge_drop', `${whoName}、${this.stackedHumans.length}人目を投下だワン！`, { minGapMs: 500 });
    this.callbacks.onTurn(`崩れるな…！バランス判定中（現在 ${this.stackedHumans.length}人積み）`);
  }

  onNetworkAction(data) {
    if (!data) return;
    if (data.kind === 'tower_drop') {
      this.spawnTowerHuman(data.x, data.angle, data.owner || 'p2');
    } else if (data.kind === 'tower_aim') {
      if (!this.canIControlNow()) {
        this.cursorX = data.x;
        this.cursorAngle = data.angle;
      }
    }
  }

  bindInput() {
    const getX = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      const cx = t ? t.clientX : e.clientX;
      return Math.max(195, Math.min(525, ((cx - rect.left) / Math.max(1, rect.width)) * 720));
    };
    this.onMove = (e) => {
      if (!this.canIControlNow()) return;
      if (e.touches && e.cancelable) e.preventDefault();
      this.cursorX = getX(e);
      if (this.isOnline) {
        this.net.send({ kind: 'tower_aim', x: this.cursorX, angle: this.cursorAngle });
      }
    };
    this.onDown = (e) => {
      if (!this.canIControlNow()) return;
      if (e.touches && e.cancelable) e.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      const cy = (((t ? t.clientY : e.clientY) - rect.top) / Math.max(1, rect.height)) * 720;
      this.cursorX = getX(e);
      if (cy < 175) {
        this.rotateRight();
      } else {
        this.dropCurrentHuman();
      }
    };
    this.canvas.addEventListener('mousemove', this.onMove);
    this.canvas.addEventListener('mousedown', this.onDown);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
    this.canvas.addEventListener('touchmove', this.onMove, { passive: false });
  }

  updateTurnPrompt() {
    const whoName = this.turnOwner === 'p1' ? this.p1Name : this.p2Name;
    this.callbacks.onTurn(`🏗️ ${whoName}の番！角度を回して台の上に積もう（落としたら負け！）`);
    if (this.turnOwner === 'p2' && !this.isOnline && !this.isLocal2P && !this.finished) {
      if (this.cpuTimer) clearTimeout(this.cpuTimer);
      this.cpuTimer = setTimeout(() => {
        if (this.finished || !this.running || this.turnOwner !== 'p2') return;
        let targetX = 360 + (Math.random() - 0.5) * 115;
        if (this.stackedHumans.length > 0 && Math.random() < 0.68) {
          const baseH = this.stackedHumans[Math.floor(Math.random() * this.stackedHumans.length)];
          targetX = Math.max(235, Math.min(485, baseH.position.x + (Math.random() - 0.5) * 52));
        }
        this.cursorX = targetX;
        this.cursorAngle = (Math.floor(Math.random() * 8) * Math.PI) / 4;
        this.spawnTowerHuman(this.cursorX, this.cursorAngle, 'p2');
      }, 850);
    }
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.updateTurnPrompt();
  }

  isAllSettled() {
    const now = performance.now();
    if (now - this.settleTimer < 820) return false;
    if (now - this.settleTimer > 3200) return true;
    return this.stackedHumans.every((h) => Matter.Body.getSpeed(h) < 0.32 && Math.abs(h.angularVelocity) < 0.04);
  }

  start() {
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.readyLocked && !this.finished) {
        if (this.stackedHumans.length >= 6) {
          this.windForce = Math.sin(now * 0.0018) * 0.00018;
          this.stackedHumans.forEach((h) => {
            Matter.Body.applyForce(h, h.position, { x: this.windForce, y: 0 });
          });
        }
        Matter.Engine.update(this.engine, 16.66);
        this.checkCollapseOrNextTurn(now);
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  checkCollapseOrNextTurn() {
    if (this.finished) return;
    const fallen = this.stackedHumans.find((h) => h.position.y > 655);
    if (fallen) {
      this.finished = true;
      const culprit = this.lastDropper;
      const winner = culprit === 'p1' ? 'p2' : 'p1';
      this.winnerLabel = winner;
      this.culpritName = culprit === 'p1' ? this.p1Name : this.p2Name;
      this.shake = 22;

      playSE('chiin', 0.95);
      const p1Won = winner === 'p1';
      const didIWin = this.isLocal2P ? p1Won : ((this.myLabel === 'p1' && p1Won) || (this.myLabel === 'p2' && !p1Won));
      this.cheerTimer = setTimeout(() => {
        if (this.running) playSE(didIWin ? 'cheer_win' : 'clap_lose', 0.9);
      }, 300);

      announceAction(
        didIWin ? 'bridge_clear' : 'self_destruct',
        `${this.culpritName}がタワーを崩落させたワン！${winner === 'p1' ? this.p1Name : this.p2Name}の勝利だワン！`
      );
      this.callbacks.onHighlight?.('climax', `③ ${this.culpritName}が人間タワーを大崩落!!`, 500);
      this.finishTimer = setTimeout(() => {
        if (!this.running) return;
        this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
      }, 1150);
      return;
    }

    if (this.waitingSettle && this.isAllSettled()) {
      this.waitingSettle = false;
      this.turnOwner = this.turnOwner === 'p1' ? 'p2' : 'p1';
      this.cursorAngle = 0;
      this.updateTurnPrompt();
    }
  }

  getMatchResultSummary() {
    const p1Won = this.winnerLabel === 'p1';
    const maxCount = Math.max(0, this.stackedHumans.length - 1);
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: p1Won ? 1 : 0,
      p2Wins: p1Won ? 0 : 1,
      targetWins: 1,
      turnMode: 'turn',
      funnyAward: `🏗️ 人間タワー建築記録：崩落まで合計 ${maxCount}人積み！（戦犯：${this.culpritName || 'なし'}）`,
      stackCount: maxCount,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  render(now = 0) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale((this.canvas.width || 1080) / 720, (this.canvas.height || 1080) / 720);

    if (this.shake > 0.3) {
      if (getAppSettings().screenShake !== false) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      }
      this.shake *= 0.86;
    }

    ctx.clearRect(0, 0, 720, 720);
    if (this.bgImg.complete) ctx.drawImage(this.bgImg, 0, 0, 720, 720);

    ctx.save();
    ctx.fillStyle = 'rgba(255, 56, 100, 0.28)';
    ctx.fillRect(0, 628, 720, 92);
    ctx.strokeStyle = '#ff2442';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.moveTo(0, 628); ctx.lineTo(720, 628); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#4cd8ff';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.roundRect(226, 543, 268, 170, 20); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff7eb3';
    ctx.beginPath(); ctx.roundRect(229, 543, 262, 34, 16); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe047';
    ctx.beginPath(); ctx.roundRect(244, 586, 232, 14, 7); ctx.fill(); ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = 'bold 14px "M PLUS Rounded 1c", "Mochiy Pop One", sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 4.5;
    ctx.fillStyle = '#ffffff';
    ctx.strokeText('♨️ 熱湯アウトライン（落ちたら負け！） ♨️', 360, 704);
    ctx.fillText('♨️ 熱湯アウトライン（落ちたら負け！） ♨️', 360, 704);
    ctx.restore();

    if (!this.finished && !this.waitingSettle) {
      const pf = this.currentTurnFighter();
      const dropY = Math.max(66, Math.min(130, this.getTopTowerY() - 105));
      ctx.save();
      ctx.strokeStyle = this.turnOwner === 'p1' ? '#0077ff' : '#e0115f';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(this.cursorX, dropY + 20); ctx.lineTo(this.cursorX, 543); ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = 0.68;
      ctx.translate(this.cursorX, dropY);
      ctx.rotate(this.cursorAngle);
      const pfSrc = getFighterDrawable(pf, false);
      if (pfSrc) ctx.drawImage(pfSrc, -52, -52, 104, 104);
      ctx.restore();
    }

    this.stackedHumans.forEach((h) => {
      ctx.save();
      ctx.translate(h.position.x, h.position.y);
      const sqAge = now - (h.squashAt || 0);
      if (sqAge >= 0 && sqAge < 420) {
        const w = Math.exp(-(sqAge / 420) * 4.5) * Math.cos((sqAge / 420) * Math.PI * 3.5) * 0.42;
        ctx.scale(1 + w, 1 - w);
      }
      ctx.rotate(h.angle);
      const hfSrc = getFighterDrawable(h.fighter, h.position.y > 600);
      if (hfSrc) ctx.drawImage(hfSrc, -52, -52, 104, 104);
      ctx.restore();
    });

    this.balloons = this.balloons.filter((b) => now - b.born < 1350);
    this.balloons.forEach((b) => {
      const p = (now - b.born) / 1350;
      ctx.save();
      ctx.globalAlpha = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
      ctx.translate(b.x, b.y - p * 18);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = b.col;
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.roundRect(-84, -18, 168, 34, 17); ctx.fill(); ctx.stroke();
      ctx.font = 'bold 13px "Mochiy Pop One", sans-serif';
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.fillText(b.text, 0, 4, 154);
      ctx.restore();
    });

    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.roundRect(170, 12, 380, 44, 22); ctx.fill(); ctx.stroke();
    ctx.font = 'bold 17px "Mochiy Pop One", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    const turnTag = this.waitingSettle
      ? `⚖️ バランス判定中...（${this.stackedHumans.length}人積み）`
      : `🏗️ 現在 ${this.stackedHumans.length}人積み ｜ 次：${this.turnOwner === 'p1' ? this.p1Name : this.p2Name}`;
    ctx.fillText(turnTag, 360, 40, 356);

    if (this.stackedHumans.length >= 6 && !this.finished) {
      ctx.fillStyle = '#9b5de5';
      ctx.beginPath(); ctx.roundRect(260, 62, 200, 24, 12); ctx.fill();
      ctx.font = 'bold 11.5px "Mochiy Pop One", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('🍃 強風ハプニング発生中!!', 360, 78);
    }

    if (this.finished && this.culpritName) {
      ctx.fillStyle = '#590d22';
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.roundRect(90, 310, 540, 66, 20); ctx.fill(); ctx.stroke();
      ctx.font = 'bold 22px "Mochiy Pop One", sans-serif';
      ctx.fillStyle = '#ffe047';
      ctx.fillText(`【悲報】${this.culpritName}、人間タワー崩壊戦犯!!`, 360, 351, 510);
    }
    ctx.restore();

    ctx.restore();
  }

  destroy() {
    this.running = false;
    if (this.cpuTimer) clearTimeout(this.cpuTimer);
    if (this.finishTimer) clearTimeout(this.finishTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
    this.canvas.removeEventListener('mousemove', this.onMove);
    this.canvas.removeEventListener('mousedown', this.onDown);
    this.canvas.removeEventListener('touchstart', this.onDown);
    this.canvas.removeEventListener('touchmove', this.onMove);
  }
}
