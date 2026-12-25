import { playSE, playComboChime, playComicFoley, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';

function mulberry32(seed) {
  let a = (seed >>> 0) || 5551234;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FindCloneGame {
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
    this.rng = mulberry32(Number(opts.matchSeed) || 7772026);

    this.targetWins = 3;
    this.p1Wins = 0;
    this.p2Wins = 0;
    this.roundNum = 0;
    this.readyLocked = true;
    this.finished = false;
    this.roundRevealUntil = 0;
    this.freezeUntil = 0;
    this.wrongAttempts = 0;

    this.crowd = [];
    this.emoteBubbles = [];
    this.targetFighter = this.p1Fighter;
    this.roundWinnerText = '';
    this.cpuSpotTimer = null;
    this.pendingTimers = [];

    this.setupRound();
    this.bindInput();
  }

  setupRound() {
    this.roundNum++;
    this.crowd = [];
    this.roundWinnerText = '';
    this.targetFighter = (this.roundNum % 2 === 1) ? this.p1Fighter : this.p2Fighter;
    const otherFighter = (this.roundNum % 2 === 1) ? this.p2Fighter : this.p1Fighter;

    const decoyCount = Math.min(34, 18 + this.roundNum * 5);
    const fakeTypes = ['upside_down', 'mirror', 'squished', 'purple_ninja', 'other_char'];

    for (let i = 0; i < decoyCount; i++) {
      const fType = fakeTypes[i % fakeTypes.length];
      this.crowd.push({
        id: `fake_${i}`,
        isReal: false,
        fakeType: fType,
        fighter: fType === 'other_char' ? otherFighter : this.targetFighter,
        x: 90 + this.rng() * 540,
        y: 165 + this.rng() * 485,
        vx: (this.rng() - 0.5) * (2.2 + this.roundNum * 0.45),
        vy: (this.rng() - 0.5) * (2.2 + this.roundNum * 0.45),
        phase: this.rng() * Math.PI * 2
      });
    }

    this.realEntity = {
      id: 'real_target',
      isReal: true,
      fakeType: 'none',
      fighter: this.targetFighter,
      x: 120 + this.rng() * 480,
      y: 185 + this.rng() * 440,
      vx: (this.rng() - 0.5) * (2.4 + this.roundNum * 0.45),
      vy: (this.rng() - 0.5) * (2.4 + this.roundNum * 0.45),
      phase: this.rng() * Math.PI * 2
    };
    this.crowd.push(this.realEntity);
    this.crowd.sort(() => this.rng() - 0.5);

    this.scheduleCpuSearch();
  }

  scheduleCpuSearch() {
    if (this.cpuSpotTimer) clearTimeout(this.cpuSpotTimer);
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished) return;
    const thinkMs = 4600 + this.rng() * 2800;
    this.cpuSpotTimer = setTimeout(() => {
      if (this.finished || !this.running || performance.now() < this.roundRevealUntil) return;
      this.claimRealTarget('p2');
    }, thinkMs);
  }

  claimRealTarget(winnerKey, fromRemote = false) {
    const now = performance.now();
    if (this.finished || now < this.roundRevealUntil) return;
    if (this.cpuSpotTimer) clearTimeout(this.cpuSpotTimer);

    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'fc_found', actor: winnerKey });
    }

    if (winnerKey === 'p1') this.p1Wins++;
    else this.p2Wins++;

    const wName = winnerKey === 'p1' ? this.p1Name : this.p2Name;
    const q = sanitizeFighterQuips(this.targetFighter.quips, 0);
    this.roundWinnerText = `🔍 ${wName} が本物を捕獲!! 「${q.attack}」`;
    this.roundRevealUntil = now + 1550;

    playSE('confirm_big', 0.95);
    playComboChime(this.p1Wins + this.p2Wins, 0.46);
    this.callbacks.onHighlight?.('clash', `② ${wName}がニセモノ大群衆から本物を発見!!`, 200);
    if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
      this.pendingTimers.push(setTimeout(() => {
        if (!this.running || this.finished) return;
        this.finished = true;
        playSE('gong_end', 0.95);
        const p1Won = this.p1Wins >= this.targetWins;
        const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
        this.pendingTimers.push(setTimeout(() => {
          if (this.running) playSE(didIWin ? 'cheer_win' : 'clap_lose', 0.9);
        }, 250));
        this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
      }, 1450));
    } else {
      playSE('cheer_round', 0.8);
      announceAction('clone_found', `${wName}が本物発見だァ！次の群衆が来るゾォ！`);
      this.pendingTimers.push(setTimeout(() => {
        if (!this.finished && this.running) this.setupRound();
      }, 1550));
    }
  }

  onNetworkAction(data) {
    if (data?.kind === 'fc_found') {
      this.claimRealTarget(data.actor, true);
    }
    if (data?.kind === 'emote') {
      this.triggerEmote(data.actor, data.icon, data.text, true);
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

  bindInput() {
    this.onDown = (e) => {
      if (e.touches && e.cancelable) e.preventDefault();
      const now = performance.now();
      if (this.readyLocked || this.finished || now < this.roundRevealUntil || now < this.freezeUntil) return;

      const rect = this.canvas.getBoundingClientRect();
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      const px = (((t ? t.clientX : e.clientX) - rect.left) / Math.max(1, rect.width)) * 720;
      const py = (((t ? t.clientY : e.clientY) - rect.top) / Math.max(1, rect.height)) * 720;

      const distReal = Math.hypot(px - this.realEntity.x, py - this.realEntity.y);
      if (distReal <= 56) {
        this.claimRealTarget(this.myKey);
        return;
      }

      const hitFake = this.crowd.find((c) => !c.isReal && Math.hypot(px - c.x, py - c.y) <= 46);
      if (hitFake) {
        this.wrongAttempts++;
        this.freezeUntil = now + 1100;
        hitFake.poofAt = now;
        playSE('chiin', 0.85);
      }
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.callbacks.onTurn('🔍 上のお題と同じ「向き・比率・色の本物」を1人だけ見つけて早押しタップ！（3本先取）');
    this.scheduleCpuSearch();
  }

  start() {
    this.running = true;
    const step = () => {
      if (!this.running) return;
      const now = performance.now();
      if (!this.readyLocked && !this.finished && now >= this.roundRevealUntil) {
        this.crowd.forEach((c) => {
          c.x += c.vx;
          c.y += c.vy;
          if (c.x < 62 || c.x > 658) c.vx *= -1;
          if (c.y < 152 || c.y > 668) c.vy *= -1;
        });
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  getMatchResultSummary() {
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      turnMode: 'turn',
      funnyAward: this.wrongAttempts >= 2
        ? `🤣 ニセモノに騙されすぎ賞：お手つきチーン ${this.wrongAttempts}回！`
        : `🔍 神の動体視力マスター賞：ニセモノ軍団から本物を瞬殺捕獲！`,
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

    ctx.fillStyle = '#202642';
    ctx.fillRect(0, 0, 720, 720);
    ctx.fillStyle = '#efe9dc';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(18, 114, 684, 588, 26); ctx.fill(); ctx.stroke();

    const isRevealing = now < this.roundRevealUntil;

    this.crowd.forEach((c) => {
      ctx.globalAlpha = (isRevealing && !c.isReal) ? 0.22 : 1.0;
      const src = getFighterDrawable(c.fighter, false);
      if (!src) return;

      ctx.save();
      ctx.translate(c.x, c.y + Math.sin(now * 0.008 + c.phase) * 3.5);
      if (c.fakeType === 'upside_down') ctx.rotate(Math.PI);
      else if (c.fakeType === 'mirror') { ctx.scale(-1, 1); ctx.rotate(0.22); }
      else if (c.fakeType === 'squished') ctx.scale(1.36, 0.62);
      else if (c.fakeType === 'purple_ninja') ctx.filter = 'hue-rotate(145deg) saturate(160%)';

      const sz = (isRevealing && c.isReal) ? 116 : 88;
      ctx.drawImage(src, -sz / 2, -sz / 2, sz, sz);
      // 色覚サポートON時：色違いニセモノ(purple_ninja)に破線リングの副次手がかりを添えて公平性を担保！
      if (c.fakeType === 'purple_ninja' && getAppSettings().colorblindAssist) {
        ctx.filter = 'none';
        ctx.strokeStyle = '#7c3aed';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      if (c.poofAt && now - c.poofAt < 700) {
        ctx.save();
        ctx.font = 'bold 14px "M PLUS Rounded 1c", sans-serif';
        ctx.fillStyle = '#ff2442';
        ctx.textAlign = 'center';
        ctx.fillText('✕ ニセモノ!!', c.x, c.y - 46);
        ctx.restore();
      }
    });
    ctx.globalAlpha = 1.0;

    if (isRevealing && this.realEntity) {
      ctx.save();
      ctx.strokeStyle = '#ff2442';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(this.realEntity.x, this.realEntity.y, 62, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffe047';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(140, 330, 440, 56, 28); ctx.fill(); ctx.stroke();
      ctx.font = 'bold 20px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.fillText(this.roundWinnerText, 360, 365, 412);
      ctx.restore();
    }

    if (now < this.freezeUntil) {
      ctx.save();
      ctx.fillStyle = 'rgba(89, 13, 34, 0.88)';
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(190, 636, 340, 48, 24); ctx.fill(); ctx.stroke();
      ctx.font = 'bold 16px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffe047';
      ctx.textAlign = 'center';
      ctx.fillText('🔔 チーン… お手つきフリーズ中!!', 360, 666);
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(18, 12, 684, 92, 22); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#fffdf0';
    ctx.strokeStyle = '#ff2442';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.roundRect(32, 20, 76, 76, 16); ctx.fill(); ctx.stroke();
    const tSrc = getFighterDrawable(this.targetFighter, false);
    if (tSrc) ctx.drawImage(tSrc, 36, 24, 68, 68);

    ctx.font = 'bold 18px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'left';
    ctx.fillText('👈 この「向き・形・色」と完全一致する本物をタップ！', 120, 48, 365);
    ctx.font = 'bold 13px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#9be7ff';
    ctx.fillText('※逆さま・左右鏡反転・ペシャンコ・色違いのニセモノに注意！', 120, 78, 365);

    ctx.fillStyle = '#ff2442';
    ctx.beginPath(); ctx.roundRect(504, 24, 184, 68, 16); ctx.fill();
    ctx.font = 'bold 22px Lilita One, "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(`${this.p1Wins} - ${this.p2Wins}`, 596, 56);
    ctx.font = 'bold 11.5px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`${this.p1Name} vs ${this.p2Name} (3先)`, 596, 80, 172);
    ctx.restore();

    // リアクションスタンプ吹き出し（群衆を邪魔しない下部左右にポップアップ表示）
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const isP1 = b.actor === 'p1';
      const who = isP1 ? this.p1Name : this.p2Name;
      const col = isP1 ? '#0088ff' : '#ff2d78';
      const bx = isP1 ? 168 : 552;
      const by = 666 - Math.min(16, p * 22);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 17px "M PLUS Rounded 1c", sans-serif';
      const label = `${who}：${b.text}`;
      const tw = Math.min(280, Math.max(120, ctx.measureText(label).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -21, tw, 42, 21); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1, tw - 18);
      ctx.restore();
    });

    ctx.restore();
  }

  destroy() {
    this.running = false;
    if (this.cpuSpotTimer) clearTimeout(this.cpuSpotTimer);
    this.pendingTimers.forEach((id) => clearTimeout(id));
    this.pendingTimers = [];
    this.canvas.removeEventListener('mousedown', this.onDown);
    this.canvas.removeEventListener('touchstart', this.onDown);
  }
}
