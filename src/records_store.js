// Personal Best Records & Win Streak Store for HUMAN TOYBOX
// Uses a dedicated localStorage key without touching any existing app keys.

const RECORDS_STORAGE_KEY = 'human_toybox_records_v1';

const DEFAULT_RECORDS = {
  totalMatches: 0,
  totalWins: 0,
  currentStreak: 0,
  bestStreak: 0,
  ohajikiBestKmh: 0,
  ohajikiFastestSec: 0,
  bridgeBestStack: 0,
  ragdollFastestSec: 0,
  wallholeBestPass: 0,
  findcloneFastestSec: 0
};

export function loadRecords() {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RECORDS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_RECORDS, ...parsed };
  } catch {
    return { ...DEFAULT_RECORDS };
  }
}

export function saveRecords(rec) {
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Record match outcome and detect any personal-best breakthrough.
 * @param {string} stageMode - 'ohajiki' | 'bridge' | 'ragdoll' | 'wallhole' | 'findclone'
 * @param {boolean} didWin
 * @param {object} metrics - { durationSec, maxKmh, stackCount, wallsPassed }
 */
export function recordMatchOutcome(stageMode, didWin, metrics = {}) {
  const rec = loadRecords();
  const breakthroughs = [];

  rec.totalMatches = (rec.totalMatches || 0) + 1;

  if (didWin) {
    rec.totalWins = (rec.totalWins || 0) + 1;
    rec.currentStreak = (rec.currentStreak || 0) + 1;
    if (rec.currentStreak > (rec.bestStreak || 0)) {
      rec.bestStreak = rec.currentStreak;
      if (rec.bestStreak >= 2) {
        breakthroughs.push(`🔥 ${rec.bestStreak}連勝 自己ベスト更新！`);
      }
    }
  } else {
    rec.currentStreak = 0;
  }

  const dur = Math.max(0.5, Number(metrics.durationSec || 0));

  if (stageMode === 'ohajiki') {
    const kmh = Math.round(Number(metrics.maxKmh || 0));
    if (kmh > (rec.ohajikiBestKmh || 0) && kmh >= 60) {
      rec.ohajikiBestKmh = kmh;
      breakthroughs.push(`💥 最高吹っ飛び ${kmh}km/h 更新！`);
    }
    if (didWin && dur > 1 && (!rec.ohajikiFastestSec || dur < rec.ohajikiFastestSec)) {
      rec.ohajikiFastestSec = Number(dur.toFixed(1));
      if (rec.totalWins >= 2) {
        breakthroughs.push(`⚡ 最速勝利 ${rec.ohajikiFastestSec}秒！`);
      }
    }
  } else if (stageMode === 'bridge') {
    const st = Math.max(0, Math.round(Number(metrics.stackCount || 0)));
    if (st > (rec.bridgeBestStack || 0) && st >= 1) {
      rec.bridgeBestStack = st;
      breakthroughs.push(`🏗️ タワー最高記録 ${st}体積み更新！`);
    }
  } else if (stageMode === 'ragdoll') {
    if (didWin && dur > 1 && (!rec.ragdollFastestSec || dur < rec.ragdollFastestSec)) {
      rec.ragdollFastestSec = Number(dur.toFixed(1));
      breakthroughs.push(`💥 タイマン最速KO ${rec.ragdollFastestSec}秒！`);
    }
  } else if (stageMode === 'wallhole') {
    const passed = Math.max(0, Math.round(Number(metrics.wallsPassed || 0)));
    if (passed > (rec.wallholeBestPass || 0) && passed >= 1) {
      rec.wallholeBestPass = passed;
      breakthroughs.push(`🧱 カベ突破記録 ${passed}枚更新！`);
    }
  } else if (stageMode === 'findclone') {
    if (didWin && dur > 1 && (!rec.findcloneFastestSec || dur < rec.findcloneFastestSec)) {
      rec.findcloneFastestSec = Number(dur.toFixed(1));
      breakthroughs.push(`🔍 ニセモノ最速撃破 ${rec.findcloneFastestSec}秒！`);
    }
  }

  saveRecords(rec);

  return {
    isNewRecord: breakthroughs.length > 0,
    headline: breakthroughs[0] || '',
    allBreakthroughs: breakthroughs,
    records: rec
  };
}

/**
 * Format compact personal-best pill text for lobby game cards.
 */
export function getLobbyRecordLabel(gameKey, rec = loadRecords()) {
  if (gameKey === 'ohajiki') {
    if (rec.ohajikiBestKmh > 0) return `🏆 最高 ${rec.ohajikiBestKmh}km/h`;
    if (rec.bestStreak >= 2) return `🔥 最高 ${rec.bestStreak}連勝`;
    return '';
  }
  if (gameKey === 'bridge') {
    return rec.bridgeBestStack > 0 ? `🏆 最高 ${rec.bridgeBestStack}体積み` : '';
  }
  if (gameKey === 'ragdoll') {
    return rec.ragdollFastestSec > 0 ? `🏆 最速 ${rec.ragdollFastestSec}秒` : '';
  }
  if (gameKey === 'wallhole') {
    return rec.wallholeBestPass > 0 ? `🏆 最高 ${rec.wallholeBestPass}枚突破` : '';
  }
  if (gameKey === 'findclone') {
    return rec.findcloneFastestSec > 0 ? `🏆 最速 ${rec.findcloneFastestSec}秒` : '';
  }
  if (gameKey === 'grandprix') {
    try {
      const rawGp = localStorage.getItem('human_toybox_gp_rank_v1');
      if (rawGp) {
        const parsed = JSON.parse(rawGp);
        const tIdx = Math.max(0, Math.min(9, Math.floor(Number(parsed?.tierIdx) || 0)));
        const namesJa = ['', '初段', '二段', '三段', '四段', '五段', '師範', '名人', '達人', '皆伝'];
        if (tIdx >= 1 && namesJa[tIdx]) {
          return `🏆 段位：${namesJa[tIdx]}`;
        }
      }
    } catch (_) {}
    return rec.bestStreak >= 2 ? `🔥 最高 ${rec.bestStreak}連勝` : '';
  }
  return '';
}
