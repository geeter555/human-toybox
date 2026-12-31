// =========================================================================
// HUMAN TOYBOX — Player Titles Collection Store (Phase 1-A)
// ・独立 localStorage キー（human_toybox_titles_v1）を使用し既存記録と完全分離
// ・オンライン同期時は titleId のみを送信し、受信側でホワイトリスト辞書変換（XSSゼロ）
// ・全18称号（初期解放1 + 基本/連勝 + 全5種目 + やり込み + 作成/オンライン/共有）
// =========================================================================

import { isEn } from './i18n.js';

const TITLES_STORAGE_KEY = 'human_toybox_titles_v1';
const VALID_ID_RE = /^[a-z0-9_]{3,28}$/;

export const TITLE_CATEGORIES = [
  { id: 'all', ja: 'すべて', en: 'All' },
  { id: 'basic', ja: '基本・連勝', en: 'Basics' },
  { id: 'games', ja: '種目別', en: 'Games' },
  { id: 'mastery', ja: 'やり込み・交流', en: 'Mastery & Social' }
];

export const TITLE_DEFS = [
  // 基本・連勝 (6)
  {
    id: 'rookie_toy',
    category: 'basic',
    icon: '🧸',
    ja: '玩具箱の新入り',
    en: 'Toybox Rookie',
    condJa: '初期解放（すぐ装備OK）',
    condEn: 'Unlocked from start',
    defaultUnlocked: true
  },
  {
    id: 'first_win',
    category: 'basic',
    icon: '🎉',
    ja: '記念すべき初白星',
    en: 'First Victory',
    condJa: '通算1勝を達成する',
    condEn: 'Win 1 match'
  },
  {
    id: 'vet_10',
    category: 'basic',
    icon: '🔥',
    ja: '常連バトル狂',
    en: 'Arena Regular',
    condJa: '通算10試合プレイする',
    condEn: 'Play 10 matches'
  },
  {
    id: 'streak_3',
    category: 'basic',
    icon: '⚡',
    ja: '怒涛の3連勝',
    en: '3-Win Streak',
    condJa: '3連勝を達成する',
    condEn: 'Reach a 3-win streak'
  },
  {
    id: 'streak_5',
    category: 'basic',
    icon: '👑',
    ja: '止まらぬ無双王',
    en: 'Unstoppable King',
    condJa: '5連勝を達成する',
    condEn: 'Reach a 5-win streak'
  },
  {
    id: 'gp_champion',
    category: 'basic',
    icon: '🏆',
    ja: 'H-1王者',
    en: 'H-1 Champion',
    condJa: 'H-1グランプリで優勝する',
    condEn: 'Win the H-1 Grand Prix'
  },

  // 種目別 (5 — 全5種目各1種)
  {
    id: 'ohajiki_cannon',
    category: 'games',
    icon: '💥',
    ja: '人間大砲',
    en: 'Human Cannonball',
    condJa: 'おはじきで100km/h以上の吹っ飛び',
    condEn: 'Hit 100 km/h+ in Flick Smash'
  },
  {
    id: 'tower_architect',
    category: 'games',
    icon: '🏗️',
    ja: '限界建築士',
    en: 'Wobble Architect',
    condJa: 'バランスタワーを5体以上積む',
    condEn: 'Stack 5+ fighters in Tower'
  },
  {
    id: 'ragdoll_blitz',
    category: 'games',
    icon: '🥊',
    ja: '秒殺パンチャー',
    en: 'Blitz Knockout',
    condJa: 'ぼこすかを15秒以内でKO勝ち',
    condEn: 'Win Brawl in 15s or less'
  },
  {
    id: 'wallhole_ninja',
    category: 'games',
    icon: '🧱',
    ja: '人間すり抜け術',
    en: 'Wall-Slip Ninja',
    condJa: 'しょうがいパニックで5枚突破',
    condEn: 'Clear 5+ walls in Obstacle Panic'
  },
  {
    id: 'findclone_hawk',
    category: 'games',
    icon: '🔍',
    ja: '鷹の目ハンター',
    en: 'Eagle-Eye Finder',
    condJa: 'かくれんぼを20秒以内で勝利',
    condEn: 'Win Fakeout Hunt in 20s or less'
  },

  // やり込み・交流 (7)
  {
    id: 'all_5_played',
    category: 'mastery',
    icon: '🎪',
    ja: '全種目制覇の遊び人',
    en: 'All-Rounder',
    condJa: '全5種目を1回ずつプレイする',
    condEn: 'Play all 5 game modes'
  },
  {
    id: 'lightning_finish',
    category: 'mastery',
    icon: '💨',
    ja: '電光石火',
    en: 'Blink & Done',
    condJa: '10秒以内に試合を決着（勝敗不問）',
    condEn: 'Finish any match within 10s'
  },
  {
    id: 'never_give_up',
    category: 'mastery',
    icon: '💪',
    ja: '不屈のチャレンジャー',
    en: 'Never Give Up',
    condJa: '通算5敗を乗り越える',
    condEn: 'Keep playing through 5 losses'
  },
  {
    id: 'toybox_legend',
    category: 'mastery',
    icon: '🌟',
    ja: 'トイボックスの主',
    en: 'Toybox Legend',
    condJa: '通算30試合プレイする',
    condEn: 'Play 30 matches'
  },
  {
    id: 'creator_debut',
    category: 'mastery',
    icon: '✂️',
    ja: 'ポーズ職人',
    en: 'Cutout Crafter',
    condJa: '自分だけのキャラを作成・保存する',
    condEn: 'Create & save a custom fighter'
  },
  {
    id: 'online_host_star',
    category: 'mastery',
    icon: '🌐',
    ja: 'オンライン常連',
    en: 'Room Party Star',
    condJa: '4桁ルームオンライン対戦をプレイ',
    condEn: 'Play an online 4-digit room match'
  },
  {
    id: 'scoop_reporter',
    category: 'mastery',
    icon: '📰',
    ja: '東トイスポ特派員',
    en: 'Scoop Reporter',
    condJa: '決着スクープ画像を保存・共有する',
    condEn: 'Save or share a Match Scoop image'
  }
];

const TITLE_MAP = new Map(TITLE_DEFS.map((d) => [d.id, d]));
const CORE_GAMES = ['ohajiki', 'bridge', 'ragdoll', 'wallhole', 'findclone'];

function createDefaultState() {
  const now = Date.now();
  return {
    unlocked: { rookie_toy: now },
    equippedId: 'rookie_toy',
    stats: {
      totalMatches: 0,
      totalWins: 0,
      totalLosses: 0,
      bestStreak: 0,
      playedGames: {},
      gpWins: 0,
      cutoutsSaved: 0,
      onlineMatches: 0,
      scoopsShared: 0,
      lightningFinishes: 0
    }
  };
}

export function isValidTitleId(id) {
  return typeof id === 'string' && VALID_ID_RE.test(id) && TITLE_MAP.has(id);
}

export function getTitleDef(id) {
  return isValidTitleId(id) ? TITLE_MAP.get(id) : null;
}

export function getTitleLabel(id, langOverride = null) {
  const def = getTitleDef(id);
  if (!def) return '';
  const useEn = langOverride ? langOverride === 'en' : isEn();
  return useEn ? def.en : def.ja;
}

export function getTitleBadgeText(id, langOverride = null) {
  const def = getTitleDef(id);
  if (!def) return '';
  const useEn = langOverride ? langOverride === 'en' : isEn();
  return `${def.icon} ${useEn ? def.en : def.ja}`;
}

export function loadTitlesState() {
  const base = createDefaultState();
  try {
    const raw = localStorage.getItem(TITLES_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;

    const unlocked = { ...base.unlocked };
    if (parsed.unlocked && typeof parsed.unlocked === 'object') {
      for (const [k, v] of Object.entries(parsed.unlocked)) {
        if (isValidTitleId(k) && Number.isFinite(Number(v))) {
          unlocked[k] = Number(v);
        }
      }
    }

    const equippedId = (parsed.equippedId === '' || (isValidTitleId(parsed.equippedId) && unlocked[parsed.equippedId]))
      ? parsed.equippedId
      : 'rookie_toy';

    const sIn = parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {};
    const playedGames = {};
    if (sIn.playedGames && typeof sIn.playedGames === 'object') {
      for (const g of CORE_GAMES) {
        const cnt = Number(sIn.playedGames[g]);
        if (Number.isFinite(cnt) && cnt > 0) playedGames[g] = Math.floor(cnt);
      }
    }

    return {
      unlocked,
      equippedId,
      stats: {
        totalMatches: Math.max(0, Math.floor(Number(sIn.totalMatches) || 0)),
        totalWins: Math.max(0, Math.floor(Number(sIn.totalWins) || 0)),
        totalLosses: Math.max(0, Math.floor(Number(sIn.totalLosses) || 0)),
        bestStreak: Math.max(0, Math.floor(Number(sIn.bestStreak) || 0)),
        playedGames,
        gpWins: Math.max(0, Math.floor(Number(sIn.gpWins) || 0)),
        cutoutsSaved: Math.max(0, Math.floor(Number(sIn.cutoutsSaved) || 0)),
        onlineMatches: Math.max(0, Math.floor(Number(sIn.onlineMatches) || 0)),
        scoopsShared: Math.max(0, Math.floor(Number(sIn.scoopsShared) || 0)),
        lightningFinishes: Math.max(0, Math.floor(Number(sIn.lightningFinishes) || 0))
      }
    };
  } catch {
    return base;
  }
}

export function saveTitlesState(state) {
  try {
    localStorage.setItem(TITLES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function getEquippedTitleId() {
  return loadTitlesState().equippedId || '';
}

export function setEquippedTitleId(id) {
  const st = loadTitlesState();
  if (id === '' || id === null) {
    st.equippedId = '';
    saveTitlesState(st);
    return { ok: true, equippedId: '' };
  }
  if (!isValidTitleId(id) || !st.unlocked[id]) {
    return { ok: false, equippedId: st.equippedId };
  }
  st.equippedId = id;
  saveTitlesState(st);
  return { ok: true, equippedId: id };
}

function tryUnlock(state, id, newlyUnlocked, now) {
  if (!isValidTitleId(id) || state.unlocked[id]) return;
  state.unlocked[id] = now;
  newlyUnlocked.push(TITLE_MAP.get(id));
}

function syncFromRecords(state, rec, newlyUnlocked, now) {
  if (!rec || typeof rec !== 'object') return;
  const totalMatches = Math.max(state.stats.totalMatches, Number(rec.totalMatches) || 0);
  const totalWins = Math.max(state.stats.totalWins, Number(rec.totalWins) || 0);
  const bestStreak = Math.max(state.stats.bestStreak, Number(rec.bestStreak) || 0);
  const totalLosses = Math.max(state.stats.totalLosses, Math.max(0, totalMatches - totalWins));

  state.stats.totalMatches = totalMatches;
  state.stats.totalWins = totalWins;
  state.stats.bestStreak = bestStreak;
  state.stats.totalLosses = totalLosses;

  if (totalWins >= 1) tryUnlock(state, 'first_win', newlyUnlocked, now);
  if (totalMatches >= 10) tryUnlock(state, 'vet_10', newlyUnlocked, now);
  if (totalMatches >= 30) tryUnlock(state, 'toybox_legend', newlyUnlocked, now);
  if (bestStreak >= 3) tryUnlock(state, 'streak_3', newlyUnlocked, now);
  if (bestStreak >= 5) tryUnlock(state, 'streak_5', newlyUnlocked, now);
  if (totalLosses >= 5) tryUnlock(state, 'never_give_up', newlyUnlocked, now);

  if ((Number(rec.ohajikiBestKmh) || 0) >= 100) tryUnlock(state, 'ohajiki_cannon', newlyUnlocked, now);
  if ((Number(rec.bridgeBestStack) || 0) >= 5) tryUnlock(state, 'tower_architect', newlyUnlocked, now);
  if ((Number(rec.ragdollFastestSec) || 0) > 0 && Number(rec.ragdollFastestSec) <= 15) {
    tryUnlock(state, 'ragdoll_blitz', newlyUnlocked, now);
  }
  if ((Number(rec.wallholeBestPass) || 0) >= 5) tryUnlock(state, 'wallhole_ninja', newlyUnlocked, now);
  if ((Number(rec.findcloneFastestSec) || 0) > 0 && Number(rec.findcloneFastestSec) <= 20) {
    tryUnlock(state, 'findclone_hawk', newlyUnlocked, now);
  }
}

/**
 * ゲーム内イベントから新称号を一括判定・永続化し、今回新たに解放された称号配列を返す
 * @param {object} ev
 * @returns {{ newlyUnlocked: Array, state: object }}
 */
export function evaluateAndUnlockTitles(ev = {}) {
  const st = loadTitlesState();
  const newlyUnlocked = [];
  const now = Date.now();

  if (ev.records) {
    syncFromRecords(st, ev.records, newlyUnlocked, now);
  }

  if (ev.type === 'match_finish') {
    if (!ev.records) {
      st.stats.totalMatches += 1;
      if (ev.didWin) st.stats.totalWins += 1;
      else st.stats.totalLosses += 1;
    }
    const sm = ev.stageMode;
    if (CORE_GAMES.includes(sm)) {
      st.stats.playedGames[sm] = (st.stats.playedGames[sm] || 0) + 1;
    }
    if (CORE_GAMES.every((g) => (st.stats.playedGames[g] || 0) >= 1)) {
      tryUnlock(st, 'all_5_played', newlyUnlocked, now);
    }

    const dur = Number(ev.durationSec) || 0;
    if (dur > 0.4 && dur <= 10) {
      st.stats.lightningFinishes += 1;
      tryUnlock(st, 'lightning_finish', newlyUnlocked, now);
    }
    if (ev.didWin && sm === 'ragdoll' && dur > 0.4 && dur <= 15) {
      tryUnlock(st, 'ragdoll_blitz', newlyUnlocked, now);
    }
    if (ev.didWin && sm === 'findclone' && dur > 0.4 && dur <= 20) {
      tryUnlock(st, 'findclone_hawk', newlyUnlocked, now);
    }
    if (sm === 'ohajiki' && (Number(ev.maxKmh) || 0) >= 100) {
      tryUnlock(st, 'ohajiki_cannon', newlyUnlocked, now);
    }
    if (sm === 'bridge' && (Number(ev.stackCount) || 0) >= 5) {
      tryUnlock(st, 'tower_architect', newlyUnlocked, now);
    }
    if (sm === 'wallhole' && (Number(ev.wallsPassed) || 0) >= 5) {
      tryUnlock(st, 'wallhole_ninja', newlyUnlocked, now);
    }
    if (ev.gpWon) {
      st.stats.gpWins += 1;
      tryUnlock(st, 'gp_champion', newlyUnlocked, now);
    }
    if (ev.isOnline) {
      st.stats.onlineMatches += 1;
      tryUnlock(st, 'online_host_star', newlyUnlocked, now);
    }
    if (st.stats.totalWins >= 1) tryUnlock(st, 'first_win', newlyUnlocked, now);
    if (st.stats.totalMatches >= 10) tryUnlock(st, 'vet_10', newlyUnlocked, now);
    if (st.stats.totalMatches >= 30) tryUnlock(st, 'toybox_legend', newlyUnlocked, now);
    if (st.stats.totalLosses >= 5) tryUnlock(st, 'never_give_up', newlyUnlocked, now);
  } else if (ev.type === 'cutout_save') {
    st.stats.cutoutsSaved += 1;
    tryUnlock(st, 'creator_debut', newlyUnlocked, now);
  } else if (ev.type === 'online_join') {
    st.stats.onlineMatches += 1;
    tryUnlock(st, 'online_host_star', newlyUnlocked, now);
  } else if (ev.type === 'collage_share') {
    st.stats.scoopsShared += 1;
    tryUnlock(st, 'scoop_reporter', newlyUnlocked, now);
  }

  // 安全フォールバック（初期解放保障）
  if (!st.unlocked.rookie_toy) st.unlocked.rookie_toy = now;

  saveTitlesState(st);
  return { newlyUnlocked, state: st };
}

export function getTitlesCatalog(category = 'all', langOverride = null) {
  const st = loadTitlesState();
  const useEn = langOverride ? langOverride === 'en' : isEn();
  const unlockedCount = TITLE_DEFS.filter((d) => Boolean(st.unlocked[d.id])).length;
  const items = TITLE_DEFS
    .filter((d) => category === 'all' || d.category === category)
    .map((d) => ({
      id: d.id,
      category: d.category,
      icon: d.icon,
      name: useEn ? d.en : d.ja,
      cond: useEn ? d.condEn : d.condJa,
      unlocked: Boolean(st.unlocked[d.id]),
      unlockedAt: st.unlocked[d.id] || 0,
      equipped: st.equippedId === d.id
    }));

  return {
    equippedId: st.equippedId,
    equippedLabel: st.equippedId ? getTitleBadgeText(st.equippedId, useEn ? 'en' : 'ja') : '',
    unlockedCount,
    totalCount: TITLE_DEFS.length,
    items,
    stats: st.stats
  };
}
