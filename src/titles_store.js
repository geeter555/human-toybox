// =========================================================================
// HUMAN TOYBOX — Player Titles Collection Store (Phase 1-A v2)
// ・独立 localStorage キー（human_toybox_titles_v1）を使用し既存記録と完全分離
// ・アイコン絵文字ゼロのスマートな文字肩書き統一（OS間ブレ・スクープ干渉ゼロ）
// ・全36称号（4段階レア度 bronze/silver/gold/legend・隠し称号6種）
// ・オンライン同期はホワイトリスト検証済み titleId のみ送信（XSSゼロ）
// =========================================================================

import { isEn } from './i18n.js';

const TITLES_STORAGE_KEY = 'human_toybox_titles_v1';
const VALID_ID_RE = /^[a-z0-9_]{3,28}$/;

export const TITLE_RARITIES = {
  bronze: { ja: '銅', en: 'BRZ' },
  silver: { ja: '銀', en: 'SLV' },
  gold: { ja: '金', en: 'GLD' },
  legend: { ja: '虹', en: 'LGD' }
};

export const TITLE_CATEGORIES = [
  { id: 'all', ja: 'すべて', en: 'All' },
  { id: 'basic', ja: '基本・連勝', en: 'Basics' },
  { id: 'games', ja: '種目別', en: 'Games' },
  { id: 'mastery', ja: 'やり込み・交流', en: 'Mastery' }
];

export const TITLE_DEFS = [
  // 基本・連勝・GP (9)
  {
    id: 'rookie_toy', category: 'basic', rarity: 'bronze',
    ja: '玩具箱の新入り', en: 'Toybox Rookie',
    condJa: '初期解放（すぐ装備OK）', condEn: 'Unlocked from start',
    defaultUnlocked: true
  },
  {
    id: 'first_win', category: 'basic', rarity: 'bronze',
    ja: '記念すべき初白星', en: 'First Victory',
    condJa: '通算1勝を達成する', condEn: 'Win 1 match'
  },
  {
    id: 'vet_10', category: 'basic', rarity: 'bronze',
    ja: '常連バトル狂', en: 'Arena Regular',
    condJa: '通算10試合プレイする', condEn: 'Play 10 matches'
  },
  {
    id: 'streak_3', category: 'basic', rarity: 'silver',
    ja: '怒涛の3連勝', en: '3-Win Streak',
    condJa: '3連勝を達成する', condEn: 'Reach a 3-win streak'
  },
  {
    id: 'streak_5', category: 'basic', rarity: 'gold',
    ja: '止まらぬ無双王', en: 'Unstoppable King',
    condJa: '5連勝を達成する', condEn: 'Reach a 5-win streak'
  },
  {
    id: 'streak_10', category: 'basic', rarity: 'legend', secret: true,
    ja: '十連勝の怪物', en: '10-Win Monster',
    condJa: '10連勝を達成する', condEn: 'Reach a 10-win streak'
  },
  {
    id: 'gp_champion', category: 'basic', rarity: 'gold',
    ja: 'H-1王者', en: 'H-1 Champion',
    condJa: 'H-1グランプリで優勝する', condEn: 'Win the H-1 Grand Prix'
  },
  {
    id: 'gp_full_champ', category: 'basic', rarity: 'legend',
    ja: '全5種目フル制覇王', en: 'Grand Slam King',
    condJa: 'H-1全5種目コースで優勝', condEn: 'Win the 5-Event H-1 Tour'
  },
  {
    id: 'all_5_winners', category: 'basic', rarity: 'gold',
    ja: '全種目ウィナー', en: '5-Event Winner',
    condJa: '全5種目で各1勝以上する', condEn: 'Win at least once in all 5 games'
  },

  // 種目別マスター (15: 全5種目×各3)
  {
    id: 'ohajiki_cannon', category: 'games', rarity: 'silver',
    ja: '人間大砲', en: 'Human Cannonball',
    condJa: 'おはじきで100km/h以上の吹っ飛び', condEn: 'Hit 100 km/h+ in Ohajiki Smash'
  },
  {
    id: 'ohajiki_supersonic', category: 'games', rarity: 'gold',
    ja: '超音速スナイパー', en: 'Supersonic Sniper',
    condJa: 'おはじきで150km/h以上の吹っ飛び', condEn: 'Hit 150 km/h+ in Ohajiki Smash'
  },
  {
    id: 'ohajiki_shutout', category: 'games', rarity: 'gold', secret: true,
    ja: '完封ストライカー', en: 'Shutout Striker',
    condJa: 'おはじきで1本も落とさず勝利(2勝以上)', condEn: 'Win Ohajiki Smash cleanly (2+ target wins)'
  },
  {
    id: 'tower_architect', category: 'games', rarity: 'silver',
    ja: '限界建築士', en: 'Wobble Architect',
    condJa: 'バランスタワーを5体以上積む', condEn: 'Stack 5+ fighters in Wobble Tower'
  },
  {
    id: 'tower_skyscraper', category: 'games', rarity: 'gold',
    ja: '天空の違法建築', en: 'Skyscraper Builder',
    condJa: 'バランスタワーを10体以上積む', condEn: 'Stack 10+ fighters in Wobble Tower'
  },
  {
    id: 'tower_height10', category: 'games', rarity: 'gold',
    ja: '高層タワー職人', en: '10m Tower Master',
    condJa: 'バランスタワーで最高10m超え', condEn: 'Reach 10m+ height in Wobble Tower'
  },
  {
    id: 'ragdoll_blitz', category: 'games', rarity: 'silver',
    ja: '秒殺パンチャー', en: 'Blitz Knockout',
    condJa: 'ぼこすかを15秒以内でKO勝ち', condEn: 'Win Slapstick 1v1 in 15s or less'
  },
  {
    id: 'ragdoll_counter', category: 'games', rarity: 'gold',
    ja: '鉄壁カウンター王', en: 'Counter Maestro',
    condJa: 'ぼこすかでカウンター2回以上', condEn: 'Land 2+ counters in one Slapstick 1v1'
  },
  {
    id: 'ragdoll_rush', category: 'games', rarity: 'silver',
    ja: 'フルボッコ番長', en: 'Combo Bully',
    condJa: 'ぼこすかで直撃10発以上', condEn: 'Land 10+ hits in one Slapstick 1v1'
  },
  {
    id: 'wallhole_ninja', category: 'games', rarity: 'silver',
    ja: '人間すり抜け術', en: 'Wall-Slip Ninja',
    condJa: 'しょうがいパニックで5枚突破', condEn: 'Clear 5+ walls in Panic Obstacle Run'
  },
  {
    id: 'wallhole_iron', category: 'games', rarity: 'gold',
    ja: '鋼のアスリート', en: 'Iron Runner',
    condJa: 'しょうがいパニックで10枚突破', condEn: 'Clear 10+ walls in Panic Obstacle Run'
  },
  {
    id: 'wallhole_flawless', category: 'games', rarity: 'gold', secret: true,
    ja: '無傷のすっぽり名人', en: 'Flawless Slip',
    condJa: 'しょうがいをライフMAXで勝利(♡3以上)', condEn: 'Win Panic Obstacle Run at full hearts (3+)'
  },
  {
    id: 'findclone_hawk', category: 'games', rarity: 'silver',
    ja: '鷹の目ハンター', en: 'Eagle-Eye Finder',
    condJa: 'かくれんぼを20秒以内で勝利', condEn: 'Win Clone Hide & Seek in 20s or less'
  },
  {
    id: 'findclone_zero_miss', category: 'games', rarity: 'gold',
    ja: '完全看破の千里眼', en: 'Eagle Vision Zero',
    condJa: 'かくれんぼをお手つき0回で勝利', condEn: 'Win Clone Hide & Seek with 0 misses'
  },
  {
    id: 'findclone_fooled', category: 'games', rarity: 'bronze', secret: true,
    ja: 'グラサンに騙されすぎ芸人', en: 'Decoy Magnet',
    condJa: 'かくれんぼでお手つき2回以上', condEn: 'Pick 2+ decoys in Clone Hide & Seek'
  },

  // やり込み・交流・珍記録 (12)
  {
    id: 'all_5_played', category: 'mastery', rarity: 'bronze',
    ja: '全種目制覇の遊び人', en: 'All-Rounder',
    condJa: '全5種目を1回ずつプレイする', condEn: 'Play all 5 game modes'
  },
  {
    id: 'lightning_finish', category: 'mastery', rarity: 'silver', secret: true,
    ja: '電光石火', en: 'Blink & Done',
    condJa: '10秒以内に試合を決着（勝敗不問）', condEn: 'Finish any match within 10s'
  },
  {
    id: 'never_give_up', category: 'mastery', rarity: 'bronze',
    ja: '不屈のチャレンジャー', en: 'Never Give Up',
    condJa: '通算5敗を乗り越える', condEn: 'Keep playing through 5 losses'
  },
  {
    id: 'toybox_legend', category: 'mastery', rarity: 'silver',
    ja: 'トイボックスの主', en: 'Toybox Veteran',
    condJa: '通算30試合プレイする', condEn: 'Play 30 matches'
  },
  {
    id: 'match_100', category: 'mastery', rarity: 'legend',
    ja: '歴戦の100試合', en: 'Century Brawler',
    condJa: '通算100試合プレイする', condEn: 'Play 100 matches'
  },
  {
    id: 'creator_debut', category: 'mastery', rarity: 'bronze',
    ja: 'ポーズ職人', en: 'Cutout Crafter',
    condJa: '自分だけのキャラを1体作成・保存', condEn: 'Create & save 1 custom fighter'
  },
  {
    id: 'creator_3', category: 'mastery', rarity: 'silver',
    ja: 'デッキ収集家', en: 'Roster Curator',
    condJa: '自分だけのキャラを3体作成・保存', condEn: 'Create & save 3 custom fighters'
  },
  {
    id: 'online_host_star', category: 'mastery', rarity: 'bronze',
    ja: 'オンライン常連', en: 'Room Party Star',
    condJa: '4桁ルームオンライン対戦をプレイ', condEn: 'Play an online 4-digit room match'
  },
  {
    id: 'online_first_win', category: 'mastery', rarity: 'silver',
    ja: '通信対戦初白星', en: 'Online First Win',
    condJa: '4桁ルームオンライン対戦で勝利', condEn: 'Win an online 4-digit room match'
  },
  {
    id: 'scoop_reporter', category: 'mastery', rarity: 'bronze',
    ja: '東トイスポ特派員', en: 'Scoop Reporter',
    condJa: '決着スクープ画像を保存・共有する', condEn: 'Save or share a Match Scoop image'
  },
  {
    id: 'scoop_desk', category: 'mastery', rarity: 'silver',
    ja: 'スクープ量産デスク', en: 'Headline Factory',
    condJa: '決着スクープ画像を5回保存・共有', condEn: 'Save or share 5 Match Scoops'
  },
  {
    id: 'secret_hunter', category: 'mastery', rarity: 'legend', secret: true,
    ja: '珍記録コレクター', en: 'Oddity Hunter',
    condJa: '他の隠し称号を3つ以上解放する', condEn: 'Unlock 3 other secret titles'
  },
  // H-1グランプリ 段位認定連動称号 (4)
  {
    id: 'gp_dan_shodan', category: 'mastery', rarity: 'bronze',
    ja: 'H-1初段', en: 'H-1 1st Dan',
    condJa: '1人用H-1段位認定で「初段」に到達', condEn: 'Reach 1st Dan in Solo H-1 Rank'
  },
  {
    id: 'gp_dan_godan', category: 'mastery', rarity: 'silver',
    ja: 'H-1五段', en: 'H-1 5th Dan',
    condJa: '1人用H-1段位認定で「五段」に到達', condEn: 'Reach 5th Dan in Solo H-1 Rank'
  },
  {
    id: 'gp_dan_meijin', category: 'mastery', rarity: 'gold',
    ja: 'H-1名人', en: 'H-1 Grandmaster',
    condJa: '1人用H-1段位認定で「名人」に到達', condEn: 'Reach Grandmaster in Solo H-1 Rank'
  },
  {
    id: 'gp_dan_kaiden', category: 'mastery', rarity: 'legend',
    ja: 'H-1皆伝', en: 'H-1 Kaiden',
    condJa: '1人用H-1段位認定で最高位「皆伝」に到達', condEn: 'Reach supreme Kaiden in Solo H-1 Rank'
  }
];

const TITLE_MAP = new Map(TITLE_DEFS.map((d) => [d.id, d]));
const CORE_GAMES = ['ohajiki', 'bridge', 'ragdoll', 'wallhole', 'findclone'];
const OTHER_SECRET_IDS = TITLE_DEFS.filter((d) => d.secret && d.id !== 'secret_hunter').map((d) => d.id);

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
      wonGames: {},
      gpWins: 0,
      gpFullWins: 0,
      cutoutsSaved: 0,
      onlineMatches: 0,
      onlineWins: 0,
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

export function getTitleRarity(id) {
  const def = getTitleDef(id);
  return def ? (def.rarity || 'bronze') : 'bronze';
}

export function getTitleLabel(id, langOverride = null) {
  const def = getTitleDef(id);
  if (!def) return '';
  const useEn = langOverride ? langOverride === 'en' : isEn();
  return useEn ? def.en : def.ja;
}

/**
 * 待機室名札・決着スクープ画像用の肩書き文字列（アイコン絵文字ゼロで文字のみスッキリ返す）
 */
export function getTitleBadgeText(id, langOverride = null) {
  return getTitleLabel(id, langOverride);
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
    const clampCnt = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(1_000_000, Math.floor(n)) : 0;
    };
    const sanitizeGameMap = (src) => {
      const out = {};
      if (src && typeof src === 'object') {
        for (const g of CORE_GAMES) {
          const cnt = clampCnt(src[g]);
          if (cnt > 0) out[g] = cnt;
        }
      }
      return out;
    };

    return {
      unlocked,
      equippedId,
      stats: {
        totalMatches: clampCnt(sIn.totalMatches),
        totalWins: clampCnt(sIn.totalWins),
        totalLosses: clampCnt(sIn.totalLosses),
        bestStreak: clampCnt(sIn.bestStreak),
        playedGames: sanitizeGameMap(sIn.playedGames),
        wonGames: sanitizeGameMap(sIn.wonGames),
        gpWins: clampCnt(sIn.gpWins),
        gpFullWins: clampCnt(sIn.gpFullWins),
        cutoutsSaved: clampCnt(sIn.cutoutsSaved),
        onlineMatches: clampCnt(sIn.onlineMatches),
        onlineWins: clampCnt(sIn.onlineWins),
        scoopsShared: clampCnt(sIn.scoopsShared),
        lightningFinishes: clampCnt(sIn.lightningFinishes)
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
  if (totalMatches >= 100) tryUnlock(state, 'match_100', newlyUnlocked, now);
  if (bestStreak >= 3) tryUnlock(state, 'streak_3', newlyUnlocked, now);
  if (bestStreak >= 5) tryUnlock(state, 'streak_5', newlyUnlocked, now);
  if (bestStreak >= 10) tryUnlock(state, 'streak_10', newlyUnlocked, now);
  if (totalLosses >= 5) tryUnlock(state, 'never_give_up', newlyUnlocked, now);

  if ((Number(rec.ohajikiBestKmh) || 0) >= 100) tryUnlock(state, 'ohajiki_cannon', newlyUnlocked, now);
  if ((Number(rec.ohajikiBestKmh) || 0) >= 150) tryUnlock(state, 'ohajiki_supersonic', newlyUnlocked, now);
  if ((Number(rec.bridgeBestStack) || 0) >= 5) tryUnlock(state, 'tower_architect', newlyUnlocked, now);
  if ((Number(rec.bridgeBestStack) || 0) >= 10) tryUnlock(state, 'tower_skyscraper', newlyUnlocked, now);
  if ((Number(rec.ragdollFastestSec) || 0) > 0 && Number(rec.ragdollFastestSec) <= 15) {
    tryUnlock(state, 'ragdoll_blitz', newlyUnlocked, now);
  }
  if ((Number(rec.wallholeBestPass) || 0) >= 5) tryUnlock(state, 'wallhole_ninja', newlyUnlocked, now);
  if ((Number(rec.wallholeBestPass) || 0) >= 10) tryUnlock(state, 'wallhole_iron', newlyUnlocked, now);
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
      if (ev.didWin) {
        st.stats.wonGames[sm] = (st.stats.wonGames[sm] || 0) + 1;
      }
    }
    if (CORE_GAMES.every((g) => (st.stats.playedGames[g] || 0) >= 1)) {
      tryUnlock(st, 'all_5_played', newlyUnlocked, now);
    }
    if (CORE_GAMES.every((g) => (st.stats.wonGames[g] || 0) >= 1)) {
      tryUnlock(st, 'all_5_winners', newlyUnlocked, now);
    }

    const dur = Number(ev.durationSec) || 0;
    if (dur > 0.4 && dur <= 10) {
      st.stats.lightningFinishes += 1;
      tryUnlock(st, 'lightning_finish', newlyUnlocked, now);
    }

    if (sm === 'ohajiki') {
      const kmh = Number(ev.maxKmh) || 0;
      if (kmh >= 100) tryUnlock(st, 'ohajiki_cannon', newlyUnlocked, now);
      if (kmh >= 150) tryUnlock(st, 'ohajiki_supersonic', newlyUnlocked, now);
      const myLosses = Number(ev.myLosses);
      const myWins = Number(ev.myWins);
      if (ev.didWin && myWins >= 2 && myLosses === 0) {
        tryUnlock(st, 'ohajiki_shutout', newlyUnlocked, now);
      }
    } else if (sm === 'bridge') {
      const sc = Number(ev.stackCount) || 0;
      const hm = Number(ev.maxHeightMeters) || 0;
      if (sc >= 5) tryUnlock(st, 'tower_architect', newlyUnlocked, now);
      if (sc >= 10) tryUnlock(st, 'tower_skyscraper', newlyUnlocked, now);
      if (hm >= 10) tryUnlock(st, 'tower_height10', newlyUnlocked, now);
    } else if (sm === 'ragdoll') {
      if (ev.didWin && dur > 0.4 && dur <= 15) tryUnlock(st, 'ragdoll_blitz', newlyUnlocked, now);
      if ((Number(ev.myCounters) || 0) >= 2) tryUnlock(st, 'ragdoll_counter', newlyUnlocked, now);
      if ((Number(ev.myHits) || 0) >= 10) tryUnlock(st, 'ragdoll_rush', newlyUnlocked, now);
    } else if (sm === 'wallhole') {
      const wp = Number(ev.wallsPassed) || 0;
      const mh = Number(ev.myHearts);
      const maxH = Number(ev.maxHearts) || 0;
      if (wp >= 5) tryUnlock(st, 'wallhole_ninja', newlyUnlocked, now);
      if (wp >= 10) tryUnlock(st, 'wallhole_iron', newlyUnlocked, now);
      if (ev.didWin && maxH >= 3 && mh === maxH) {
        tryUnlock(st, 'wallhole_flawless', newlyUnlocked, now);
      }
    } else if (sm === 'findclone') {
      if (ev.didWin && dur > 0.4 && dur <= 20) tryUnlock(st, 'findclone_hawk', newlyUnlocked, now);
      const wa = Number(ev.wrongAttempts);
      if (ev.didWin && Number.isFinite(wa) && wa === 0) {
        tryUnlock(st, 'findclone_zero_miss', newlyUnlocked, now);
      }
      if (Number.isFinite(wa) && wa >= 2) {
        tryUnlock(st, 'findclone_fooled', newlyUnlocked, now);
      }
    }

    if (ev.gpWon) {
      st.stats.gpWins += 1;
      tryUnlock(st, 'gp_champion', newlyUnlocked, now);
      if (String(ev.gpCourse) === '5') {
        st.stats.gpFullWins += 1;
        tryUnlock(st, 'gp_full_champ', newlyUnlocked, now);
      }
    }
    if (ev.isOnline) {
      st.stats.onlineMatches += 1;
      tryUnlock(st, 'online_host_star', newlyUnlocked, now);
      if (ev.didWin) {
        st.stats.onlineWins += 1;
        tryUnlock(st, 'online_first_win', newlyUnlocked, now);
      }
    }
    if (st.stats.totalWins >= 1) tryUnlock(st, 'first_win', newlyUnlocked, now);
    if (st.stats.totalMatches >= 10) tryUnlock(st, 'vet_10', newlyUnlocked, now);
    if (st.stats.totalMatches >= 30) tryUnlock(st, 'toybox_legend', newlyUnlocked, now);
    if (st.stats.totalMatches >= 100) tryUnlock(st, 'match_100', newlyUnlocked, now);
    if (st.stats.totalLosses >= 5) tryUnlock(st, 'never_give_up', newlyUnlocked, now);
  } else if (ev.type === 'cutout_save') {
    st.stats.cutoutsSaved += 1;
    tryUnlock(st, 'creator_debut', newlyUnlocked, now);
    if (st.stats.cutoutsSaved >= 3) tryUnlock(st, 'creator_3', newlyUnlocked, now);
  } else if (ev.type === 'online_join') {
    // onlineMatches は試合完走時（match_finish）のみ加算し二重カウントを防止
    tryUnlock(st, 'online_host_star', newlyUnlocked, now);
  } else if (ev.type === 'collage_share') {
    st.stats.scoopsShared += 1;
    tryUnlock(st, 'scoop_reporter', newlyUnlocked, now);
    if (st.stats.scoopsShared >= 5) tryUnlock(st, 'scoop_desk', newlyUnlocked, now);
  } else if (ev.type === 'gp_rank_sync') {
    const tierIdx = Number(ev.tierIdx) || 0;
    if (tierIdx >= 1) tryUnlock(st, 'gp_dan_shodan', newlyUnlocked, now);
    if (tierIdx >= 5) tryUnlock(st, 'gp_dan_godan', newlyUnlocked, now);
    if (tierIdx >= 7) tryUnlock(st, 'gp_dan_meijin', newlyUnlocked, now);
    if (tierIdx >= 9) tryUnlock(st, 'gp_dan_kaiden', newlyUnlocked, now);
  }

  if (Number(ev.gpTierIdx) >= 1) {
    const tierIdx = Number(ev.gpTierIdx) || 0;
    if (tierIdx >= 1) tryUnlock(st, 'gp_dan_shodan', newlyUnlocked, now);
    if (tierIdx >= 5) tryUnlock(st, 'gp_dan_godan', newlyUnlocked, now);
    if (tierIdx >= 7) tryUnlock(st, 'gp_dan_meijin', newlyUnlocked, now);
    if (tierIdx >= 9) tryUnlock(st, 'gp_dan_kaiden', newlyUnlocked, now);
  }

  // メタ隠し称号：他のシークレット3つ以上解放
  const unlockedSecrets = OTHER_SECRET_IDS.filter((sid) => Boolean(st.unlocked[sid])).length;
  if (unlockedSecrets >= 3) {
    tryUnlock(st, 'secret_hunter', newlyUnlocked, now);
  }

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
    .map((d) => {
      const unlocked = Boolean(st.unlocked[d.id]);
      const isSecretLocked = Boolean(d.secret && !unlocked);
      const rarityMeta = TITLE_RARITIES[d.rarity] || TITLE_RARITIES.bronze;
      return {
        id: d.id,
        category: d.category,
        rarity: d.rarity || 'bronze',
        rarityLabel: useEn ? rarityMeta.en : rarityMeta.ja,
        secret: Boolean(d.secret),
        secretLocked: isSecretLocked,
        name: isSecretLocked ? (useEn ? '???' : '？？？') : (useEn ? d.en : d.ja),
        cond: isSecretLocked
          ? (useEn ? 'Hidden title — discover in play!' : '隠し称号 — プレイして発見しよう！')
          : (useEn ? d.condEn : d.condJa),
        unlocked,
        unlockedAt: st.unlocked[d.id] || 0,
        equipped: st.equippedId === d.id
      };
    });

  return {
    equippedId: st.equippedId,
    equippedRarity: st.equippedId ? getTitleRarity(st.equippedId) : 'bronze',
    equippedLabel: st.equippedId ? getTitleBadgeText(st.equippedId, useEn ? 'en' : 'ja') : '',
    unlockedCount,
    totalCount: TITLE_DEFS.length,
    items,
    stats: st.stats
  };
}
