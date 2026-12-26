// =========================================================================
// HUMAN TOYBOX 共通ゲーム基盤パターン集（A4: Game Programming Patterns）
// =========================================================================
// 1. MatchPhaseMachine : 全ゲーム共通の進行フェーズ制御（演出被りを構造から防止）
// 2. CommandLog        : 操作コマンドの標準記録（将来のオンライン同期・リプレイ対応）
// 3. GameEventQueue    : 物理イベントの疎結合キュー＆同時発火コアレッシング
// 4. ObjectPool        : 破片・パーティクルの固定長プール再利用（モバイル60fps維持）
// 5. buildVoronoiRectShards : クッション壁のボロノイ風多角形破片生成

export const MATCH_PHASES = Object.freeze({
  IDLE: 'IDLE',
  INTRO_READY: 'INTRO_READY',
  COIN_TOSS: 'COIN_TOSS',
  TURN_CUTIN: 'TURN_CUTIN',
  PLAYER_AIM: 'PLAYER_AIM',
  PHYSICS_RESOLVE: 'PHYSICS_RESOLVE',
  FINISH_ANIM: 'FINISH_ANIM',
  RESULT: 'RESULT'
});

/**
 * 1. State パターン：開始演出〜操作〜決着の直列遷移を保証するフェーズマシン
 */
export class MatchPhaseMachine {
  constructor(initialPhase = MATCH_PHASES.INTRO_READY) {
    this.phase = initialPhase;
    this.enteredAt = performance.now();
    this.history = [{ phase: initialPhase, at: this.enteredAt }];
    this.listeners = new Set();
  }

  transition(nextPhase, meta = null) {
    if (!nextPhase || nextPhase === this.phase) return false;
    const prev = this.phase;
    const now = performance.now();
    this.phase = nextPhase;
    this.enteredAt = now;
    this.history.push({ from: prev, phase: nextPhase, at: now, meta });
    if (this.history.length > 48) this.history.shift();
    for (const fn of this.listeners) {
      try {
        fn(nextPhase, prev, meta);
      } catch (_) {
        // 観測リスナーの例外でゲームループを止めない
      }
    }
    return true;
  }

  is(phaseName) {
    return this.phase === phaseName;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

/**
 * 2. Command パターン：ショット・投下・回転・スタンプを統一エンベロープで記録
 */
export class CommandLog {
  constructor(gameId, seed = 0) {
    this.gameId = gameId;
    this.seed = seed;
    this.seq = 0;
    this.entries = [];
  }

  record(type, actor, payload = {}) {
    const entry = {
      seq: ++this.seq,
      t: Math.round(performance.now()),
      type,
      actor,
      payload
    };
    this.entries.push(entry);
    if (this.entries.length > 240) this.entries.shift();
    return entry;
  }

  exportReplay() {
    return {
      gameId: this.gameId,
      seed: this.seed,
      commands: this.entries.slice()
    };
  }

  clear() {
    this.seq = 0;
    this.entries.length = 0;
  }
}

/**
 * 3. Event Queue パターン：物理衝突や壁破壊イベントをフレーム単位で整理して配信
 */
export class GameEventQueue {
  constructor() {
    this.queue = [];
    this.handlers = new Map();
    this.lastEmitByKey = new Map();
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }

  emit(type, payload = {}, opts = {}) {
    const now = performance.now();
    const dedupeKey = opts.dedupeKey || null;
    const cooldownMs = Number(opts.cooldownMs) || 0;
    if (dedupeKey && cooldownMs > 0) {
      const prev = this.lastEmitByKey.get(dedupeKey) || 0;
      if (now - prev < cooldownMs) return false;
      this.lastEmitByKey.set(dedupeKey, now);
    }
    this.queue.push({ type, payload, priority: Number(opts.priority) || 0, at: now });
    return true;
  }

  flush() {
    if (!this.queue.length) return;
    const batch = this.queue.splice(0, this.queue.length);
    if (batch.length > 1) {
      batch.sort((a, b) => b.priority - a.priority);
    }
    for (const ev of batch) {
      const set = this.handlers.get(ev.type);
      if (!set || !set.size) continue;
      for (const fn of set) {
        try {
          fn(ev.payload, ev);
        } catch (_) {
          // ハンドラ例外を隔離
        }
      }
    }
  }

  clear() {
    this.queue.length = 0;
    this.lastEmitByKey.clear();
  }
}

/**
 * 4. Object Pool パターン：毎フレームの配列再確保・GCスパイクを防ぐ固定長プール
 */
export class ObjectPool {
  constructor(capacity, factory) {
    this.capacity = Math.max(8, capacity);
    this.items = Array.from({ length: this.capacity }, () => {
      const obj = factory();
      obj._active = false;
      return obj;
    });
    this.cursor = 0;
  }

  acquire() {
    for (let i = 0; i < this.capacity; i++) {
      const idx = (this.cursor + i) % this.capacity;
      const item = this.items[idx];
      if (!item._active) {
        item._active = true;
        this.cursor = (idx + 1) % this.capacity;
        return item;
      }
    }
    // 満杯時は最古スロットを安全にリサイクル
    const item = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.capacity;
    item._active = true;
    return item;
  }

  forEachActive(fn) {
    for (let i = 0; i < this.capacity; i++) {
      const item = this.items[i];
      if (item._active) fn(item);
    }
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) {
      this.items[i]._active = false;
    }
  }
}

/**
 * 5. クッション壁のボロノイ風多角形破片ジェネレーター（redblobgames半平面クリップ応用）
 *    矩形 (-halfW..halfW, -halfH..halfH) をジッター付きボロノイ母点へ分割し、
 *    それぞれの凸多角形セル（ローカル重心＋頂点配列）を返す。
 */
function clipPolygonByHalfPlane(poly, ax, ay, bx, by) {
  // 母点 A に近い側: (P - M) · (A - B) >= 0  (M = (A+B)/2)
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const nx = ax - bx;
  const ny = ay - by;
  const inside = (p) => (p.x - mx) * nx + (p.y - my) * ny >= 0;

  const out = [];
  const len = poly.length;
  if (len === 0) return out;

  for (let i = 0; i < len; i++) {
    const curr = poly[i];
    const prev = poly[(i + len - 1) % len];
    const currIn = inside(curr);
    const prevIn = inside(prev);

    if (currIn !== prevIn) {
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const denom = dx * nx + dy * ny;
      if (Math.abs(denom) > 1e-6) {
        const t = ((mx - prev.x) * nx + (my - prev.y) * ny) / denom;
        out.push({ x: prev.x + dx * t, y: prev.y + dy * t });
      }
    }
    if (currIn) out.push(curr);
  }
  return out;
}

export function buildVoronoiRectShards(halfW = 110, halfH = 14, cols = 5, rows = 2) {
  const seeds = [];
  const cellW = (halfW * 2) / cols;
  const cellH = (halfH * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = -halfW + (c + 0.22 + Math.random() * 0.56) * cellW;
      const sy = -halfH + (r + 0.2 + Math.random() * 0.6) * cellH;
      seeds.push({ x: sx, y: sy });
    }
  }

  const baseRect = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH }
  ];

  const shards = [];
  for (let i = 0; i < seeds.length; i++) {
    let poly = baseRect;
    const a = seeds[i];
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const b = seeds[j];
      poly = clipPolygonByHalfPlane(poly, a.x, a.y, b.x, b.y);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;

    let cx = 0;
    let cy = 0;
    for (const p of poly) {
      cx += p.x;
      cy += p.y;
    }
    cx /= poly.length;
    cy /= poly.length;

    const localPts = poly.map((p) => ({ x: p.x - cx, y: p.y - cy }));
    shards.push({ cx, cy, pts: localPts });
  }
  return shards;
}

/**
 * 6. PausableTimers：設定モーダル等を開いた時に全タイマー（CPU思考・ラウンド遷移・READY/GO等）を
 *    ミリ秒単位で一時停止し、閉じた瞬間に残り時間そのままから再開させる共通タイマー管理
 */
export class PausableTimers {
  constructor() {
    this._entries = new Map();
    this._nextId = 1;
    this._paused = false;
    this._pausedAt = 0;
  }

  get paused() {
    return this._paused;
  }

  setTimeout(fn, delayMs = 0) {
    const id = this._nextId++;
    const safeDelay = Math.max(0, Number(delayMs) || 0);
    const entry = {
      id,
      fn,
      remaining: safeDelay,
      startedAt: performance.now(),
      handle: null
    };
    this._entries.set(id, entry);
    if (!this._paused) {
      entry.handle = setTimeout(() => {
        this._entries.delete(id);
        fn();
      }, safeDelay);
    }
    return id;
  }

  clearTimeout(id) {
    if (!id) return;
    const entry = this._entries.get(id);
    if (!entry) return;
    if (entry.handle) clearTimeout(entry.handle);
    this._entries.delete(id);
  }

  pause(now = performance.now()) {
    if (this._paused) return;
    this._paused = true;
    this._pausedAt = now;
    for (const entry of this._entries.values()) {
      if (entry.handle) {
        clearTimeout(entry.handle);
        entry.handle = null;
      }
      const elapsed = Math.max(0, now - entry.startedAt);
      entry.remaining = Math.max(0, entry.remaining - elapsed);
    }
  }

  resume(now = performance.now()) {
    if (!this._paused) return;
    this._paused = false;
    for (const entry of [...this._entries.values()]) {
      entry.startedAt = now;
      entry.handle = setTimeout(() => {
        this._entries.delete(entry.id);
        entry.fn();
      }, entry.remaining);
    }
  }

  clearAll() {
    for (const entry of this._entries.values()) {
      if (entry.handle) clearTimeout(entry.handle);
    }
    this._entries.clear();
    this._paused = false;
  }
}
