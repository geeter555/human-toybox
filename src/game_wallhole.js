import { playSE, playComboChime, playComicFoley, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, getFighterInkStamp, sanitizeFighterQuips } from './cutout.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera } from './juice.js';

function mulberry32(seed) {
  let a = (seed >>> 0) || 987654321;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WallHoleGame {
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
    this.rng = mulberry32(Number(opts.matchSeed) || 202604);

    this.readyLocked = true;
    this.finished = false;
    this.camShake = new TraumaCamera({ maxPx: 18, maxRot: 0.012, decayPerSec: 2.3 });
    this._shakeLegacy = 0;

    this.lanes = {
      p1: { centerY: 230, minY: 132, maxY: 328, y: 230, angle: 0, hearts: 3, passed: 0, hurtUntil: 0, splats: [], balloon: null, emote: null },
      p2: { centerY: 550, minY: 452, maxY: 648, y: 550, angle: 0, hearts: 3, passed: 0, hurtUntil: 0, splats: [], balloon: null, emote: null }
    };

    this.totalWalls = 6;
    this.wallIndex = 0;
    this.currentWall = null;
    this.dragging = false;
    this.lastDragPt = null;
    this.finishTimer = null;
    this.cheerTimer = null;

    this.spawnNextWall();
    this.bindInput();
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.4 && this.camShake) this.camShake.addFromLegacyShake(v, -1, 0);
  }

  computeProjectedSpanY(fighter, angleRad, radius = 48) {
    let minY = 999, maxY = -999;
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    // 64x64 滑らか実写輪郭ポリゴンから回転後の厳密な上下幅を投影計算（手足・頭の1pxレベル一致！）
    const drawable = getFighterDrawable(fighter, false);
    const profile = extractSmoothHumanColliders(drawable);
    if (profile && profile.fixtures && profile.fixtures.length > 0) {
      const spriteSize = 108;
      for (const fx of profile.fixtures) {
        if (!fx.verts) continue;
        for (let i = 0; i < fx.verts.length; i++) {
          const px = fx.verts[i][0] * spriteSize;
          const py = fx.verts[i][1] * spriteSize;
          const rotY = px * sinA + py * cosA;
          if (rotY < minY) minY = rotY;
          if (rotY > maxY) maxY = rotY;
        }
      }
    } else {
      (fighter.hull || []).forEach((pt) => {
        const py = (pt.x * sinA + pt.y * cosA) * radius;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      });
    }
    if (minY > maxY) return { minY: -36, maxY: 36 };
    return { minY, maxY };
  }

  findBestAngleForFighter(fighter) {
    let bestAng = 0;
    let bestH = 9999;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const sp = this.computeProjectedSpanY(fighter, a, 48);
      if (sp.maxY - sp.minY < bestH) {
        bestH = sp.maxY - sp.minY;
        bestAng = a;
      }
    }
    return { bestAng, minHeight: bestH };
  }

  spawnNextWall() {
    this.wallIndex++;
    const f1Best = this.findBestAngleForFighter(this.p1Fighter);
    const f2Best = this.findBestAngleForFighter(this.p2Fighter);
    const reqH = Math.max(66, Math.max(f1Best.minHeight, f2Best.minHeight));
    const margin = Math.max(15, 42 - this.wallIndex * 4);
    const gapH = Math.min(148, reqH + margin);
    const offsetFromCenter = Math.round((this.rng() - 0.5) * 96);

    const wallColors = ['#ff5e9c', '#ff9f1c', '#9b5de5', '#00b4ff', '#ff4d4d', '#2ec4b6'];
    this.currentWall = {
      num: this.wallIndex,
      x: 760,
      w: 58,
      speed: 3.1 + this.wallIndex * 0.45,
      gapOffset: offsetFromCenter,
      gapH,
      color: wallColors[(this.wallIndex - 1) % wallColors.length],
      resolvedP1: false,
      cpuTargetAng: f2Best.bestAng + (this.rng() - 0.5) * 0.24,
      cpuTargetOff: offsetFromCenter + (this.rng() - 0.5) * 18
    };
  }

  rotateLeft() { this.adjustLane(this.myKey, 0, -0.28); }
  rotateRight() { this.adjustLane(this.myKey, 0, 0.28); }
  moveUp() { this.adjustLane(this.myKey, -22, 0); }
  moveDown() { this.adjustLane(this.myKey, 22, 0); }

  local2PMove(dir) {
    if (!this.isLocal2P) return;
    if (dir === 'left') this.adjustLane('p2', 0, -0.28);
    if (dir === 'right') this.adjustLane('p2', 0, 0.28);
    if (dir === 'up') this.adjustLane('p2', -22, 0);
    if (dir === 'down') this.adjustLane('p2', 22, 0);
  }

  adjustLane(key, dy, dAng) {
    if (this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln) return;
    ln.y = Math.max(ln.minY, Math.min(ln.maxY, ln.y + dy));
    ln.angle += dAng;
    if (Math.abs(dAng) > 0.05) playSE('cursor', 0.5);
    if (this.isOnline && key === this.myKey) {
      this.net.send({ kind: 'wh_pose', actor: key, y: ln.y, angle: ln.angle });
    }
  }

  onNetworkAction(data) {
    if (data?.kind === 'wh_pose' && this.lanes[data.actor]) {
      this.lanes[data.actor].y = data.y;
      this.lanes[data.actor].angle = data.angle;
    }
    if (data?.kind === 'emote') {
      this.triggerEmote(data.actor, data.icon, data.text, true);
    }
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    if (this.finished) return;
    const ln = this.lanes[actorLabel];
    if (!ln) return;
    const cleanText = String(text || 'ナイス!').slice(0, 16);
    ln.emote = { text: cleanText, born: performance.now(), dur: 1950 };
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: actorLabel, icon, text: cleanText });
    }
  }

  bindInput() {
    const getPt = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      return {
        x: (((t ? t.clientX : e.clientX) - rect.left) / Math.max(1, rect.width)) * 720,
        y: (((t ? t.clientY : e.clientY) - rect.top) / Math.max(1, rect.height)) * 720
      };
    };
    this.onDown = (e) => {
      if (this.readyLocked || this.finished) return;
      this.dragging = true;
      this.lastDragPt = getPt(e);
    };
    this.onMove = (e) => {
      if (!this.dragging || !this.lastDragPt || this.readyLocked || this.finished) return;
      if (e.cancelable) e.preventDefault();
      const pt = getPt(e);
      const dx = pt.x - this.lastDragPt.x;
      const dy = pt.y - this.lastDragPt.y;
      this.lastDragPt = pt;
      const targetKey = (this.isLocal2P && pt.y > 390) ? 'p2' : this.myKey;
      this.adjustLane(targetKey, dy * 1.15, dx * 0.018);
    };
    this.onUp = () => { this.dragging = false; this.lastDragPt = null; };

    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
    window.addEventListener('touchmove', this.onMove, { passive: false });
    window.addEventListener('touchend', this.onUp);
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.callbacks.onTurn('🧱 迫るカベ穴に引っかからないよう、ドラッグまたはボタンでキャラを回転＆上下移動！');
  }

  evaluateWallPass(key, fighter, now) {
    const ln = this.lanes[key];
    const w = this.currentWall;
    const span = this.computeProjectedSpanY(fighter, ln.angle, 46);
    const charTop = ln.y + span.minY;
    const charBot = ln.y + span.maxY;
    const holeTop = ln.centerY + w.gapOffset - w.gapH / 2;
    const holeBot = ln.centerY + w.gapOffset + w.gapH / 2;

    const cleanFit = (charTop >= holeTop - 6) && (charBot <= holeBot + 6);
    const q = sanitizeFighterQuips(fighter.quips, key === 'p1' ? 0 : 1);

    if (cleanFit) {
      ln.passed++;
      playSE('confirm_big', 0.86);
      playComboChime(ln.passed, 0.45);
      ln.balloon = { text: `✨フィット!「${q.attack}」`, col: '#1fd173', born: now };
    } else {
      ln.hearts = Math.max(0, ln.hearts - 1);
      ln.hurtUntil = now + 900;
      this.shake = 16;
      playSE('wall_break', 0.95);
      const stamp = getFighterInkStamp(fighter);
      if (stamp) ln.splats.push({ stamp, y: ln.y, angle: ln.angle, born: now });
      ln.balloon = { text: `💥激突!「${q.hit}」`, col: '#ff2442', born: now };
      this.callbacks.onHighlight?.('clash', '② カベに顔面激突!! キャラ魚拓が残った！', 180);
    }
  }

  finishMatch() {
    if (this.finished) return;
    this.finished = true;
    const l1 = this.lanes.p1;
    const l2 = this.lanes.p2;
    const p1Score = l1.passed * 10 + l1.hearts * 3;
    const p2Score = l2.passed * 10 + l2.hearts * 3;
    const p1Won = p1Score >= p2Score;

    playSE('gong_end', 0.95);
    const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
    this.cheerTimer = setTimeout(() => {
      if (this.running) playSE(didIWin ? 'cheer_win' : 'clap_lose', 0.9);
    }, 260);
    this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
  }

  start() {
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.readyLocked && !this.finished && this.currentWall) {
        const w = this.currentWall;
        w.x -= w.speed;

        if (!this.isOnline && !this.isLocal2P) {
          const l2 = this.lanes.p2;
          const desiredY = l2.centerY + w.cpuTargetOff;
          l2.y += (desiredY - l2.y) * 0.065;
          l2.angle += (w.cpuTargetAng - l2.angle) * 0.075;
        }

        const playerX = 168;
        if (!w.resolvedP1 && w.x <= playerX + 24) {
          w.resolvedP1 = true;
          this.evaluateWallPass('p1', this.p1Fighter, now);
          this.evaluateWallPass('p2', this.p2Fighter, now);

          if (this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
            this.finishTimer = setTimeout(() => {
              if (this.running) this.finishMatch();
            }, 650);
          }
        }

        if (w.x < -80 && !this.finished) {
          if (this.wallIndex >= this.totalWalls || this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
            this.finishMatch();
          } else {
            this.spawnNextWall();
          }
        }
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  getMatchResultSummary() {
    const l1 = this.lanes.p1;
    const l2 = this.lanes.p2;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: l1.passed,
      p2Wins: l2.passed,
      targetWins: this.totalWalls,
      turnMode: 'turn',
      funnyAward: `🧱 カベ穴シンデレラフィット賞：${l1.passed >= l2.passed ? this.p1Name : this.p2Name}（突破 ${Math.max(l1.passed, l2.passed)}/${this.totalWalls}枚）`,
      wallsPassed: this.lanes[this.myKey]?.passed || l1.passed,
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

    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(360 + camSample.x, 360 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-360, -360);
    }
    this._shakeLegacy = 0;

    ctx.fillStyle = '#241848';
    ctx.fillRect(0, 0, 720, 720);

    const drawLaneTrack = (key, topY, h, bgCol, nameStr, fighter) => {
      const ln = this.lanes[key];
      ctx.save();
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(14, topY, 692, h, 22); ctx.fill(); ctx.stroke();

      ln.splats.forEach((sp) => {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.translate(168, sp.y);
        ctx.rotate(sp.angle);
        ctx.drawImage(sp.stamp, -48, -48, 96, 96);
        ctx.restore();
      });

      const w = this.currentWall;
      if (w) {
        const holeTop = ln.centerY + w.gapOffset - w.gapH / 2;
        const holeBot = ln.centerY + w.gapOffset + w.gapH / 2;
        ctx.fillStyle = w.color;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;

        if (holeTop > topY + 6) {
          ctx.beginPath();
          ctx.roundRect(w.x - w.w / 2, topY + 4, w.w, holeTop - (topY + 4), 10);
          ctx.fill(); ctx.stroke();
        }
        const laneBot = topY + h - 4;
        if (holeBot < laneBot - 6) {
          ctx.beginPath();
          ctx.roundRect(w.x - w.w / 2, holeBot, w.w, laneBot - holeBot, 10);
          ctx.fill(); ctx.stroke();
        }
        ctx.strokeStyle = '#ffe047';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(115, holeTop); ctx.lineTo(w.x, holeTop);
        ctx.moveTo(115, holeBot); ctx.lineTo(w.x, holeBot);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const isHurt = now < ln.hurtUntil;
      const span = this.computeProjectedSpanY(fighter, ln.angle, 46);
      ctx.strokeStyle = isHurt ? '#ff2442' : '#0088ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(112, ln.y + span.minY);
      ctx.lineTo(112, ln.y + span.maxY);
      ctx.stroke();

      ctx.save();
      ctx.translate(168, ln.y);
      if (isHurt) ctx.scale(0.65, 1.32);
      ctx.rotate(ln.angle);
      const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg);
      const src = getFighterDrawable(fighter, isHurt && hasHurt);
      if (src) ctx.drawImage(src, -54, -54, 108, 108);
      ctx.restore();

      ctx.fillStyle = '#1c103b';
      ctx.beginPath(); ctx.roundRect(26, topY + 10, 276, 32, 16); ctx.fill();
      ctx.font = 'bold 14px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffe047';
      ctx.textAlign = 'left';
      const heartsStr = '❤️'.repeat(ln.hearts) + '🖤'.repeat(Math.max(0, 3 - ln.hearts));
      ctx.fillText(`${nameStr} ${heartsStr} 突破:${ln.passed}/${this.totalWalls}`, 38, topY + 31, 254);

      if (ln.balloon && now - ln.balloon.born < 1100) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ln.balloon.col;
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.roundRect(195, ln.y - 54, 190, 34, 17); ctx.fill(); ctx.stroke();
        ctx.font = 'bold 13px "M PLUS Rounded 1c", sans-serif';
        ctx.fillStyle = '#1c103b';
        ctx.textAlign = 'center';
        ctx.fillText(ln.balloon.text, 290, ln.y - 32, 176);
      }

      // リアクションスタンプ吹き出し（文章のみ表示・レーン内に収める）
      if (ln.emote && now - ln.emote.born < ln.emote.dur) {
        const ep = (now - ln.emote.born) / ln.emote.dur;
        const eAlpha = ep > 0.76 ? Math.max(0, (1 - ep) / 0.24) : 1;
        const ex = 278;
        const ey = Math.max(topY + 66, Math.min(topY + h - 32, ln.y - 46 - Math.min(12, ep * 18)));
        ctx.save();
        ctx.globalAlpha = eAlpha;
        ctx.font = '900 16px "M PLUS Rounded 1c", sans-serif';
        const tw = Math.min(200, Math.max(82, ctx.measureText(ln.emote.text).width + 26));
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = key === 'p1' ? '#0088ff' : '#ff2d78';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.roundRect(ex - tw / 2, ey - 19, tw, 38, 19); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#1c103b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ln.emote.text, ex, ey + 1, tw - 16);
        ctx.restore();
      }

      ctx.restore();
    };

    drawLaneTrack('p1', 74, 304, '#efe9dc', this.p1Name, this.p1Fighter);
    drawLaneTrack('p2', 394, 304, '#e6f4ff', this.p2Name, this.p2Fighter);

    ctx.fillStyle = '#ffe047';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(175, 14, 370, 46, 23); ctx.fill(); ctx.stroke();
    ctx.font = 'bold 19px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#1c103b';
    ctx.textAlign = 'center';
    ctx.fillText(`🧱 カベ穴シルエット抜け (WALL ${this.wallIndex}/${this.totalWalls})`, 360, 44, 346);

    ctx.restore();
  }

  destroy() {
    this.running = false;
    if (this.finishTimer) clearTimeout(this.finishTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('touchstart', this.onDown);
    window.removeEventListener('touchmove', this.onMove);
    window.removeEventListener('touchend', this.onUp);
  }
}
