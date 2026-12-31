// Pure logic module for Global Popular Game #1 ranking (shared by Cloudflare Worker & Node regression tests)
export const POPULAR_GAME_KEYS = ['bridge', 'ohajiki', 'ragdoll', 'wallhole', 'findclone'];
export const DEFAULT_POPULAR_GAME = 'bridge';
export const POPULAR_MIN_TOTAL_PLAYS = 50;

export function computePopularGamePayload(rawCounts = {}) {
  const counts = {};
  let totalPlays = 0;
  for (const key of POPULAR_GAME_KEYS) {
    const n = Number(rawCounts?.[key]);
    const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    counts[key] = safe;
    totalPlays += safe;
  }
  const thresholdReached = totalPlays >= POPULAR_MIN_TOTAL_PLAYS;
  let topGame = DEFAULT_POPULAR_GAME;
  if (thresholdReached) {
    let bestCount = -1;
    for (const key of POPULAR_GAME_KEYS) {
      if (counts[key] > bestCount) {
        bestCount = counts[key];
        topGame = key;
      }
    }
  }
  return {
    ok: true,
    topGame,
    defaultGame: DEFAULT_POPULAR_GAME,
    thresholdReached,
    minThreshold: POPULAR_MIN_TOTAL_PLAYS,
    totalPlays,
    counts
  };
}
