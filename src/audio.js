const SOUND_GROUPS = {
  // UI System Sounds (効果音ラボ)
  pop: ['/assets/audio/ui_click.mp3'],
  confirm_big: ['/assets/audio/ui_confirm_big.mp3'],
  cursor: ['/assets/audio/ui_cursor.mp3'],
  cancel: ['/assets/audio/ui_cancel.mp3'],
  buzz: ['/assets/audio/ui_cancel.mp3'],

  // Battle Impact & Gimmick Sounds (効果音ラボ + オリジナル物理SE)
  hit: [
    '/assets/audio/hit_fast1.mp3',
    '/assets/audio/hit_fast2.mp3',
    '/assets/audio/hit_fast3.mp3'
  ],
  hit_heavy: [
    '/assets/audio/hit_smash1.mp3',
    '/assets/audio/hit_smash2.mp3'
  ],
  finish_zoom: ['/assets/audio/finish_zoom.wav'],
  wall_break: ['/assets/audio/wall_break.mp3'],
  bumper: ['/assets/audio/bumper_boing.wav'],
  glue: ['/assets/audio/glue_snap.wav'],
  chiin: ['/assets/audio/chiin_bell.wav'],
  banana_slip: ['/assets/audio/slip_banana.wav'],
  harisen: ['/assets/audio/harisen_slap.wav'],
  clone_poof: ['/assets/audio/poof_clone.wav'],

  // Boxing Gong & Stadium Crowd Reactions (効果音ラボ)
  whistle: ['/assets/audio/gong_start.mp3'],
  gong_start: ['/assets/audio/gong_start.mp3'],
  ko: ['/assets/audio/gong_end.mp3'],
  gong_end: ['/assets/audio/gong_end.mp3'],
  cheer_round: [
    '/assets/audio/cheer_wow.mp3',
    '/assets/audio/cheer_round.mp3'
  ],
  cheer_win: ['/assets/audio/cheer_win.mp3'],
  clap_lose: ['/assets/audio/clap_lose.mp3']
};

// Optional max duration cap (seconds) to trim any trailing silent padding cleanly
const SOUND_MAX_DURATION = {
  cursor: 0.24,
  cancel: 0.35,
  pop: 0.55
};

const BGM_FALLBACK_SRC = '/assets/audio/bgm_athletic.mp3'; // OpenTracks: MAKOOTO「どうぶつ大運動会」
export const BGM_TRACKS = {
  title: '/assets/audio/bgm_title_party.mp3',          // OpenTracks: ゆーぎり「たのしいパーティ」
  lobby: '/assets/audio/bgm_athletic.mp3',             // OpenTracks: MAKOOTO「どうぶつ大運動会」（ロビー・準備画面）
  ohajiki: '/assets/audio/bgm_ohajiki_matchup.mp3',    // OpenTracks: マイマイシ「MATCH UP!!」
  bridge: '/assets/audio/bgm_tower_puzzle.mp3',        // OpenTracks:「パズルDEポンっ！」
  ragdoll: '/assets/audio/bgm_ragdoll_dobattle.mp3',   // OpenTracks: チョコミント「Do-Battle!!」
  wallhole: '/assets/audio/bgm_wallhole_thinking.mp3', // OpenTracks: HRK「Thinking time」
  findclone: '/assets/audio/bgm_findclone_thinking.mp3'// OpenTracks: MFP「Thinking Time」
};

// 全7曲の波形自己相関・ゼロクロス実測によるシームレスループ設定（案A：フレーズ繰り返し点＆前後無音完全カット）
export const BGM_LOOP_CONFIG = {
  title:     { introStart: 0.0474, loopStart: 20.7200, loopEnd: 43.2201, xfadeSec: 0.060 },
  lobby:     { introStart: 0.0123, loopStart: 0.0123,  loopEnd: 74.6667, xfadeSec: 0.012 },
  ohajiki:   { introStart: 0.1251, loopStart: 3.2800,  loopEnd: 36.9660, xfadeSec: 0.350 },
  bridge:    { introStart: 2.0105, loopStart: 18.5000, loopEnd: 56.9000, xfadeSec: 0.030 },
  ragdoll:   { introStart: 0.0207, loopStart: 0.0207,  loopEnd: 96.0437, xfadeSec: 0.012 },
  wallhole:  { introStart: 0.0000, loopStart: 0.0000,  loopEnd: 72.0000, xfadeSec: 0.010 },
  findclone: { introStart: 0.0000, loopStart: 9.5000,  loopEnd: 73.5000, xfadeSec: 0.030 }
};
const BGM_SRC = BGM_FALLBACK_SRC;
const SETTINGS_STORAGE_KEY = 'nb_app_settings_v27';
// 実況音声は今後のアップデートで差し替え予定のため一時完全OFF（音声通信・再生・TTSをすべて停止）
export const COMMENTARY_VOICE_ENABLED = false;

export const DEFAULT_APP_SETTINGS = {
  masterMuted: false,
  bgmVolume: 50,         // 0..100（初回起動時の既定音量バランスはすべて50%）
  seVolume: 50,          // 0..100
  voiceVolume: 50,       // 0..100
  screenShake: true,     // true | false
  reduceFlash: false,    // 点滅・フラッシュ控えめ（アクセシビリティ）
  colorblindAssist: false // 1P(★)/2P(◆)シンボル併用サポート
};

function sanitizeSettings(raw = {}) {
  const clampInt = (val, lo, hi, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : fallback;
  };
  return {
    masterMuted: Boolean(raw.masterMuted ?? DEFAULT_APP_SETTINGS.masterMuted),
    bgmVolume: clampInt(raw.bgmVolume, 0, 100, DEFAULT_APP_SETTINGS.bgmVolume),
    seVolume: clampInt(raw.seVolume, 0, 100, DEFAULT_APP_SETTINGS.seVolume),
    voiceVolume: clampInt(raw.voiceVolume, 0, 100, DEFAULT_APP_SETTINGS.voiceVolume),
    screenShake: raw.screenShake !== undefined ? Boolean(raw.screenShake) : DEFAULT_APP_SETTINGS.screenShake,
    reduceFlash: raw.reduceFlash !== undefined ? Boolean(raw.reduceFlash) : DEFAULT_APP_SETTINGS.reduceFlash,
    colorblindAssist: raw.colorblindAssist !== undefined ? Boolean(raw.colorblindAssist) : DEFAULT_APP_SETTINGS.colorblindAssist
  };
}

let appSettings = (() => {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (saved) return sanitizeSettings(JSON.parse(saved));
  } catch (_) {}
  return { ...DEFAULT_APP_SETTINGS };
})();

const settingsListeners = new Set();

export function getAppSettings() {
  return { ...appSettings };
}

export function onAppSettingsChange(fn) {
  settingsListeners.add(fn);
  return () => settingsListeners.delete(fn);
}

const seHtmlFallback = {}; // url -> HTMLAudioElement
const seWebBuffers = {};   // url -> { buffer, trimOffset, playDuration }
const lastVariantIdx = {}; // key -> last random index

let bgmAudio = null;
let bgmUnlocked = false;
let bgmIntensityLevel = 'normal'; // 'normal' | 'tension' | 'climax'
let currentBgmTrackId = 'title';
const bgmTrackPool = {};
const bgmTrackMissing = new Set();
const bgmSeamlessCache = {};   // trackId -> { buffer, loopStart, loopEnd, introStart }
const bgmSeamlessOrder = [];   // LRU順序（iOS WKWebView PCM RAM上限保護）
const MAX_SEAMLESS_BGM_CACHE = 3; // 現在曲＋lobby＋直近1曲に制限し ~159MB 常駐を回避
const bgmSeamlessLoading = {}; // trackId -> Promise
let bgmWebSource = null;
let bgmWebGain = null;
let bgmWebTrackId = null;
let bgmWebPausedOffset = 0;
let bgmWebStartedCtxTime = 0;
let bgmWebStartedOffset = 0;
let bgmDuckFactor = 1.0;
let bgmDuckHoldTimer = null;
let bgmDuckRecoverRaf = null;

let audioCtx = null;
const voiceBuffers = {};
let voiceEngineType = 'none';
let currentVoiceSource = null;
let currentVoiceGain = null;
let preferredBrowserVoice = null;
let lastVoiceTime = 0;
let voiceSubtitleListener = null;

export function setVoiceSubtitleListener(fn) {
  voiceSubtitleListener = fn;
}

function getEffectiveBgmGain() {
  if (appSettings.masterMuted || appSettings.bgmVolume <= 0) return 0;
  // 100% maps to 0.38 max so energetic brass BGM never masks punch SE or MC commentary
  return (appSettings.bgmVolume / 100) * 0.38 * bgmDuckFactor;
}

function cancelBgmDuck() {
  if (bgmDuckHoldTimer) {
    clearTimeout(bgmDuckHoldTimer);
    bgmDuckHoldTimer = null;
  }
  if (bgmDuckRecoverRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(bgmDuckRecoverRaf);
    bgmDuckRecoverRaf = null;
  }
  bgmDuckFactor = 1.0;
}

function applyBgmGainImmediate() {
  const g = Math.min(1, Math.max(0, getEffectiveBgmGain()));
  if (bgmWebGain && audioCtx) {
    try {
      bgmWebGain.gain.cancelScheduledValues(audioCtx.currentTime);
      bgmWebGain.gain.setValueAtTime(g, audioCtx.currentTime);
    } catch (_) {
      try { bgmWebGain.gain.value = g; } catch (__) {}
    }
  }
  if (bgmAudio) {
    try { bgmAudio.volume = bgmWebSource ? 0 : g; } catch (_) {}
  }
}

function getCurrentWebBgmOffset() {
  const entry = bgmWebTrackId ? bgmSeamlessCache[bgmWebTrackId] : null;
  if (!entry || !bgmWebSource || !audioCtx) return bgmWebPausedOffset || 0;
  const elapsed = Math.max(0, audioCtx.currentTime - bgmWebStartedCtxTime);
  let pos = bgmWebStartedOffset + elapsed;
  const loopLen = entry.loopEnd - entry.loopStart;
  if (loopLen > 0.1 && pos >= entry.loopEnd) {
    pos = entry.loopStart + ((pos - entry.loopStart) % loopLen);
  }
  return Math.max(0, Math.min(entry.buffer.duration - 0.01, pos));
}

function stopWebBgm(preserveOffset = false, immediate = false) {
  if (preserveOffset && bgmWebSource) {
    bgmWebPausedOffset = getCurrentWebBgmOffset();
  } else if (!preserveOffset) {
    bgmWebPausedOffset = 0;
  }
  const oldSrc = bgmWebSource;
  const oldGain = bgmWebGain;
  bgmWebSource = null;
  bgmWebGain = null;
  if (!preserveOffset) bgmWebTrackId = null;

  if (oldSrc) {
    try { oldSrc.onended = null; } catch (_) {}
    const ctx = audioCtx;
    if (!immediate && oldGain && ctx && ctx.state === 'running') {
      try {
        const now = ctx.currentTime;
        const cur = Math.max(0.0001, oldGain.gain.value);
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(cur, now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + 0.025);
        oldSrc.stop(now + 0.032);
        oldSrc.onended = () => {
          try { oldSrc.disconnect(); } catch (_) {}
          try { oldGain.disconnect(); } catch (_) {}
        };
        return;
      } catch (_) {}
    }
    try { oldSrc.stop(); } catch (_) {}
    try { oldSrc.disconnect(); } catch (_) {}
  }
  if (oldGain) {
    try { oldGain.disconnect(); } catch (_) {}
  }
}

/**
 * 波形に等パワー・コサインクロスフェードを焼き込んだサンプル精度シームレスループAudioBufferを生成
 */
function buildSeamlessLoopAudioBuffer(ctx, decoded, cfg = {}) {
  const sr = decoded.sampleRate;
  const nCh = decoded.numberOfChannels;
  const totalSamples = decoded.length;
  const introStart = Math.max(0, Math.min(decoded.duration - 1, Number(cfg.introStart) || 0));
  const loopEndRaw = Math.min(decoded.duration, Number(cfg.loopEnd) || decoded.duration);
  const loopStartRaw = Math.max(introStart, Math.min(loopEndRaw - 1, Number(cfg.loopStart) ?? introStart));

  const introSample = Math.min(totalSamples - 1, Math.round(introStart * sr));
  const endSample = Math.max(introSample + Math.round(sr * 0.5), Math.min(totalSamples, Math.round(loopEndRaw * sr)));
  const loopStartOrigSample = Math.max(introSample, Math.min(endSample - 1, Math.round(loopStartRaw * sr)));

  const outLen = Math.max(1, endSample - introSample);
  const relLoopStart = Math.max(0, (loopStartOrigSample - introSample) / sr);
  const relLoopEnd = outLen / sr;

  const outBuf = ctx.createBuffer(nCh, outLen, sr);
  const xfadeSec = Math.max(0.008, Math.min(0.6, Number(cfg.xfadeSec) || 0.025));
  const maxXfade = Math.floor(Math.min(xfadeSec * sr, (endSample - loopStartOrigSample) * 0.25));

  for (let c = 0; c < nCh; c++) {
    const src = decoded.getChannelData(c);
    const dst = outBuf.getChannelData(c);
    dst.set(src.subarray(introSample, endSample));

    // 先頭15msの滑らかなハーフコサインフェードインで再生開始時のポップノイズ・クリックを完全防止
    const headFade = Math.min(Math.round(sr * 0.015), outLen);
    for (let i = 0; i < headFade; i++) {
      const t = i / headFade;
      dst[i] *= 0.5 * (1 - Math.cos(Math.PI * t));
    }

    // ループ終端へ「loopStart直前区間」を等パワー(cos/sin)クロスフェード焼き込み → 繋ぎ目の波形・音色が100%連続！
    if (maxXfade > 8 && loopStartOrigSample >= maxXfade) {
      const preStart = loopStartOrigSample - maxXfade;
      const dstTailStart = outLen - maxXfade;
      for (let i = 0; i < maxXfade; i++) {
        const t = i / maxXfade; // 0..1
        const wOut = Math.cos(t * Math.PI * 0.5);
        const wIn = Math.sin(t * Math.PI * 0.5);
        dst[dstTailStart + i] = dst[dstTailStart + i] * wOut + src[preStart + i] * wIn;
      }
    } else if (maxXfade > 8) {
      // loopStart が曲頭付近のループ済み音源（lobby / ragdoll / wallhole）は、極短10ms等パワーブレンドでゼロクロス接続
      const edgeFade = Math.min(maxXfade, Math.round(sr * 0.012));
      const dstTailStart = outLen - edgeFade;
      for (let i = 0; i < edgeFade; i++) {
        const t = i / edgeFade;
        const wOut = Math.cos(t * Math.PI * 0.5);
        const wIn = Math.sin(t * Math.PI * 0.5);
        dst[dstTailStart + i] = dst[dstTailStart + i] * wOut + dst[i] * wIn;
      }
    }
  }

  return { buffer: outBuf, loopStart: relLoopStart, loopEnd: relLoopEnd, introStart };
}

function touchSeamlessBgmLru(key) {
  const idx = bgmSeamlessOrder.indexOf(key);
  if (idx >= 0) bgmSeamlessOrder.splice(idx, 1);
  bgmSeamlessOrder.push(key);
  while (bgmSeamlessOrder.length > MAX_SEAMLESS_BGM_CACHE) {
    const evictIdx = bgmSeamlessOrder.findIndex((k) => k !== key && k !== currentBgmTrackId && k !== bgmWebTrackId && k !== 'lobby');
    if (evictIdx < 0) break;
    const evictKey = bgmSeamlessOrder.splice(evictIdx, 1)[0];
    delete bgmSeamlessCache[evictKey];
  }
}

function loadSeamlessBgmBuffer(trackId, autoPlayIfCurrent = true) {
  const key = BGM_TRACKS[trackId] ? trackId : 'lobby';
  if (bgmSeamlessCache[key]) {
    touchSeamlessBgmLru(key);
    return Promise.resolve(bgmSeamlessCache[key]);
  }
  if (bgmSeamlessLoading[key]) return bgmSeamlessLoading[key];
  const ctx = getAudioCtx();
  if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

  const url = BGM_TRACKS[key];
  bgmSeamlessLoading[key] = fetch(url)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
    .then((decoded) => {
      if (!decoded) return null;
      const cfg = BGM_LOOP_CONFIG[key] || {};
      const built = buildSeamlessLoopAudioBuffer(ctx, decoded, cfg);
      bgmSeamlessCache[key] = built;
      touchSeamlessBgmLru(key);
      // 読み込み完了時点でまだ同じ曲が再生対象かつフォアグラウンドなら、Web Audioで先頭からノイズゼロ開始
      // ※HTML <audio> が再生中に途中乗っ取りするとMP3デコーダ遅延差でブツッ/ズレ音が出るため途中ハンドオーバーはしない
      if (
        autoPlayIfCurrent &&
        currentBgmTrackId === key &&
        bgmUnlocked &&
        !bgmPausedByBackground &&
        getEffectiveBgmGain() > 0 &&
        !bgmWebSource &&
        (!bgmAudio || bgmAudio.paused)
      ) {
        startWebBgmIfReady(key, false);
      }
      return built;
    })
    .catch(() => null)
    .finally(() => { delete bgmSeamlessLoading[key]; });
  return bgmSeamlessLoading[key];
}

/**
 * 準備画面などで次に鳴るバトルBGMを裏デコードしておき、開始時の待ち＆ノイズを完全ゼロにする
 */
export function preloadBgmTrack(trackId) {
  const key = BGM_TRACKS[trackId] ? trackId : 'lobby';
  loadSeamlessBgmBuffer(key, false);
}

function startWebBgmIfReady(trackId, handoverFromHtml = false) {
  const key = BGM_TRACKS[trackId] ? trackId : 'lobby';
  const entry = bgmSeamlessCache[key];
  const ctx = getAudioCtx();
  if (!entry || !ctx || ctx.state !== 'running') return false;
  const gain = getEffectiveBgmGain();
  if (gain <= 0) return false;

  let startOffset = 0;
  if (handoverFromHtml && bgmAudio && !bgmAudio.paused) {
    const htmlPos = Math.max(0, (bgmAudio.currentTime || 0) - (entry.introStart || 0));
    const loopLen = entry.loopEnd - entry.loopStart;
    if (loopLen > 0.1 && htmlPos >= entry.loopEnd) {
      startOffset = entry.loopStart + ((htmlPos - entry.loopStart) % loopLen);
    } else {
      startOffset = Math.max(0, Math.min(entry.buffer.duration - 0.05, htmlPos));
    }
  } else if (bgmWebTrackId === key && bgmWebPausedOffset > 0) {
    startOffset = Math.max(0, Math.min(entry.buffer.duration - 0.05, bgmWebPausedOffset));
  }

  stopWebBgm(false);

  const src = ctx.createBufferSource();
  src.buffer = entry.buffer;
  src.loop = true;
  src.loopStart = entry.loopStart;
  src.loopEnd = entry.loopEnd;

  const gNode = ctx.createGain();
  const now = ctx.currentTime;
  // 再生開始・途中復帰のいずれも必ず 0.0001 -> targetGain の滑らかな25msフェードインをかけてクリックノイズを根絶
  gNode.gain.setValueAtTime(0.0001, now);
  gNode.gain.linearRampToValueAtTime(gain, now + 0.025);

  src.connect(gNode);
  gNode.connect(ctx.destination);
  src.start(now, startOffset);

  bgmWebSource = src;
  bgmWebGain = gNode;
  bgmWebTrackId = key;
  bgmWebStartedCtxTime = now;
  bgmWebStartedOffset = startOffset;
  bgmWebPausedOffset = 0;

  if (bgmAudio && !bgmAudio.paused) {
    try { bgmAudio.pause(); } catch (_) {}
  }
  return true;
}

/**
 * フィニッシュズーム等の決定的な瞬間にBGMを一瞬引っ込め、SEの衝撃と時空停止感を際立たせる
 */
export function duckBgmTemporarily(duckRatio = 0.16, holdMs = 740, recoverMs = 280) {
  if ((!bgmAudio && !bgmWebSource) || appSettings.masterMuted || appSettings.bgmVolume <= 0) return;
  cancelBgmDuck();
  bgmDuckFactor = Math.max(0.05, Math.min(1.0, duckRatio));
  applyBgmGainImmediate();

  bgmDuckHoldTimer = setTimeout(() => {
    bgmDuckHoldTimer = null;
    const startAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const fromRatio = bgmDuckFactor;
    const step = () => {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const p = Math.min(1, (now - startAt) / Math.max(16, recoverMs));
      bgmDuckFactor = fromRatio + (1.0 - fromRatio) * (1 - Math.pow(1 - p, 2));
      applyBgmGainImmediate();
      if (p < 1 && typeof requestAnimationFrame === 'function') {
        bgmDuckRecoverRaf = requestAnimationFrame(step);
      } else {
        bgmDuckFactor = 1.0;
        bgmDuckRecoverRaf = null;
        applyBgmGainImmediate();
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      bgmDuckRecoverRaf = requestAnimationFrame(step);
    } else {
      bgmDuckFactor = 1.0;
      applyBgmGainImmediate();
    }
  }, holdMs);
}

function applyLiveAudioVolumes() {
  const gain = getEffectiveBgmGain();
  if (gain <= 0) {
    if (bgmWebSource) stopWebBgm(true);
    if (bgmAudio && !bgmAudio.paused) {
      try { bgmAudio.pause(); } catch (_) {}
    }
  } else {
    applyBgmGainImmediate();
    if (bgmUnlocked && !bgmWebSource) {
      if (!startWebBgmIfReady(currentBgmTrackId, false)) {
        const ctx = getAudioCtx();
        if (ctx) {
          loadSeamlessBgmBuffer(currentBgmTrackId, true).then((buf) => {
            if (!buf && bgmAudio && bgmAudio.paused && getEffectiveBgmGain() > 0 && !bgmWebSource) {
              bgmAudio.play().catch(() => {});
            }
          });
        } else if (bgmAudio && bgmAudio.paused) {
          bgmAudio.play().catch(() => {});
        }
      }
    }
  }
  if (currentVoiceGain) {
    const vGain = appSettings.masterMuted ? 0 : (appSettings.voiceVolume / 100);
    currentVoiceGain.gain.value = vGain;
  }
  if (appSettings.masterMuted || appSettings.voiceVolume <= 0) {
    stopCurrentVoice();
  }
}

export function updateAppSettings(patch = {}) {
  appSettings = sanitizeSettings({ ...appSettings, ...patch });
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(appSettings));
  } catch (_) {}
  applyLiveAudioVolumes();
  const snap = getAppSettings();
  settingsListeners.forEach((fn) => {
    try { fn(snap); } catch (_) {}
  });
  return snap;
}

export function resetAppSettings() {
  return updateAppSettings({ ...DEFAULT_APP_SETTINGS });
}

let bgmPausedByBackground = false;

/**
 * アプリがバックグラウンドへ移行した際にBGM・AudioContextを一時停止（Capacitor / ブラウザ共通）
 */
export function setAppBackgroundAudioPaused(isBackground) {
  if (isBackground) {
    if (bgmWebSource || (bgmAudio && !bgmAudio.paused)) {
      bgmPausedByBackground = true;
      if (bgmWebSource) stopWebBgm(true, true);
      if (bgmAudio && !bgmAudio.paused) {
        try { bgmAudio.pause(); } catch (_) {}
      }
    }
    if (audioCtx && audioCtx.state === 'running') {
      audioCtx.suspend().catch(() => {});
    }
  } else {
    const resumeDone = (audioCtx && audioCtx.state === 'suspended')
      ? audioCtx.resume().catch(() => {})
      : Promise.resolve();
    if (bgmPausedByBackground) {
      bgmPausedByBackground = false;
      resumeDone.then(() => {
        if (bgmUnlocked && getEffectiveBgmGain() > 0 && !bgmWebSource) {
          if (!startWebBgmIfReady(currentBgmTrackId, false)) {
            const ctx = getAudioCtx();
            if (ctx) {
              loadSeamlessBgmBuffer(currentBgmTrackId, true);
            } else if (bgmAudio) {
              bgmAudio.play().catch(() => {});
            }
          }
        }
      });
    }
  }
}

function getAudioCtx() {
  if (!audioCtx && typeof window !== 'undefined') {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function detectFirstSoundOffset(audioBuffer, threshold = 0.015) {
  const data = audioBuffer.getChannelData(0);
  const sr = audioBuffer.sampleRate;
  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i]) > threshold) {
      return Math.max(0, (i / sr) - 0.004);
    }
  }
  return 0;
}

function detectActiveDuration(audioBuffer, trimOffset, threshold = 0.008) {
  const data = audioBuffer.getChannelData(0);
  const sr = audioBuffer.sampleRate;
  for (let i = data.length - 1; i >= 0; i--) {
    if (Math.abs(data[i]) > threshold) {
      const endSec = Math.min(audioBuffer.duration, (i / sr) + 0.035);
      return Math.max(0.05, endSec - trimOffset);
    }
  }
  return Math.max(0.05, audioBuffer.duration - trimOffset);
}

function pickBestBrowserJapaneseVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('ja'));
  if (!voices.length) return;
  preferredBrowserVoice =
    voices.find((v) => v.name.includes('Keita') && v.name.includes('Natural')) ||
    voices.find((v) => v.name.includes('Nanami') && v.name.includes('Natural')) ||
    voices.find((v) => v.name.includes('Natural')) ||
    voices.find((v) => v.name.includes('Google')) ||
    voices[0];
}

export async function preloadSounds() {
  // 1) タイトルBGMをWeb Audioで最優先デコード（AudioContext停止中でもdecodeAudioDataは完了する！）
  // ※HTML <audio>とWeb Audioの二重再生・途中切替による再生冒頭ノイズを完全に防ぐため、Web Audio単独で開始する
  bgmAudio = createOrGetBgmAudio('title');
  bgmAudio.volume = getEffectiveBgmGain();
  const ctx = getAudioCtx();
  if (ctx) {
    const titlePromise = loadSeamlessBgmBuffer('title', false).then((built) => {
      if (built && currentBgmTrackId === 'title' && !bgmPausedByBackground && getEffectiveBgmGain() > 0 && !bgmWebSource && ctx.state === 'running') {
        bgmUnlocked = true;
        startWebBgmIfReady('title', false);
      }
      // タイトル準備後にロビーBGMも裏で先読みしておき、画面遷移時の0msノイズレス再生を保証
      loadSeamlessBgmBuffer('lobby', false);
      return built;
    });
    // タイトルBGMデコード帯域を最優先（最大650ms待ってからSE群を軽量バッチ読み込み）
    await Promise.race([titlePromise, new Promise((resolve) => setTimeout(resolve, 650))]);
  } else if (bgmAudio.volume > 0) {
    bgmAudio.play().then(() => { bgmUnlocked = true; }).catch(() => {});
  }

  const uniqueUrls = new Set();
  Object.values(SOUND_GROUPS).forEach((arr) => arr.forEach((u) => uniqueUrls.add(u)));

  // SEのHTMLAudioフォールバックは preload='none'（WebAudio側でfetchデコードするため二重通信を完全廃止！）
  uniqueUrls.forEach((url) => {
    const a = new Audio(url);
    a.preload = 'none';
    seHtmlFallback[url] = a;
  });

  if (COMMENTARY_VOICE_ENABLED && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    pickBestBrowserJapaneseVoice();
    window.speechSynthesis.onvoiceschanged = pickBestBrowserJapaneseVoice;
  }

  const runBatched = async (items, batchSize, worker) => {
    for (let i = 0; i < items.length; i += batchSize) {
      await Promise.all(items.slice(i, i + batchSize).map(worker));
    }
  };

  if (ctx) {
    // タイトルBGM再生を阻害しないよう、SEデコードを5本ずつの軽量バッチで裏読み込み！
    runBatched(Array.from(uniqueUrls), 5, async (url) => {
      try {
        const r = await fetch(url);
        if (!r.ok) return;
        const arr = await r.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        const trimOffset = detectFirstSoundOffset(decoded, 0.014);
        const playDuration = detectActiveDuration(decoded, trimOffset, 0.006);
        seWebBuffers[url] = { buffer: decoded, trimOffset, playDuration };
      } catch (_) {}
    }).catch(() => {});
  }

  // Decode pre-generated announcer voice clips only when COMMENTARY_VOICE_ENABLED is true
  if (!COMMENTARY_VOICE_ENABLED) return;
  try {
    const res = await fetch('/assets/audio/voice/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const manifest = await res.json();
    voiceEngineType = manifest.engine || 'google-neural';
    if (!ctx || !manifest.files) return;

    const rateBoost = voiceEngineType === 'google-neural' ? 1.28 : (voiceEngineType === 'voicevox' ? 1.0 : 1.05);
    await runBatched(Object.entries(manifest.files), 5, async ([clipKey, filename]) => {
      try {
        const r = await fetch(`/assets/audio/voice/${filename}`);
        if (!r.ok) return;
        const arr = await r.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        voiceBuffers[clipKey] = {
          buffer: decoded,
          trimOffset: detectFirstSoundOffset(decoded, 0.016),
          rate: rateBoost
        };
      } catch (_) {}
    });
  } catch (_) {}
}

function createOrGetBgmAudio(trackId) {
  const key = BGM_TRACKS[trackId] ? trackId : 'lobby';
  if (bgmTrackMissing.has(key)) {
    return createOrGetBgmAudio('lobby');
  }
  if (!bgmTrackPool[key]) {
    const a = new Audio(BGM_TRACKS[key]);
    a.loop = true;
    a.preload = key === 'title' ? 'auto' : 'none';
    a.volume = getEffectiveBgmGain();
    a.addEventListener('error', () => {
      if (key !== 'lobby') {
        bgmTrackMissing.add(key);
        if (bgmAudio === a) {
          const fb = createOrGetBgmAudio('lobby');
          bgmAudio = fb;
          fb.volume = getEffectiveBgmGain();
          if (bgmUnlocked && fb.volume > 0 && fb.paused) fb.play().catch(() => {});
        }
      }
    });
    bgmTrackPool[key] = a;
  }
  return bgmTrackPool[key];
}

export function setBgmTrack(trackId = 'lobby') {
  const nextId = BGM_TRACKS[trackId] ? trackId : 'lobby';
  const sameTrack = currentBgmTrackId === nextId;
  currentBgmTrackId = nextId;
  const nextAudio = createOrGetBgmAudio(nextId);
  if (sameTrack && (bgmWebSource || (bgmAudio === nextAudio && !bgmAudio.paused))) {
    ensureBGM();
    return;
  }
  stopWebBgm(false);
  if (bgmAudio) {
    try {
      bgmAudio.pause();
      bgmAudio.currentTime = 0;
    } catch (_) {}
  }
  bgmAudio = nextAudio;
  bgmIntensityLevel = 'normal';
  cancelBgmDuck();
  const introOffset = BGM_LOOP_CONFIG[nextId]?.introStart || 0;
  try {
    bgmAudio.playbackRate = 1.0;
    bgmAudio.currentTime = introOffset;
  } catch (_) {}
  const gain = getEffectiveBgmGain();
  bgmAudio.volume = gain;
  if (bgmUnlocked && gain > 0) {
    // Web Audio単独でクリーン開始（キャッシュ済みなら0ms、未デコードならデコード完了直後にノイズゼロで先頭から再生）
    // ※HTML <audio> との途中乗っ取り再生によるブツッ／ズレ音を完全撤廃！
    const ctx = getAudioCtx();
    if (ctx) {
      if (!startWebBgmIfReady(nextId, false)) {
        loadSeamlessBgmBuffer(nextId, true).then((built) => {
          if (!built && currentBgmTrackId === nextId && !bgmPausedByBackground && getEffectiveBgmGain() > 0 && !bgmWebSource) {
            bgmAudio.play().catch(() => {});
          }
        });
      }
    } else {
      bgmAudio.play().catch(() => {});
    }
  } else {
    loadSeamlessBgmBuffer(nextId, false);
  }
}

let ensureBgmInFlight = null;

export function ensureBGM() {
  const ctx = getAudioCtx();
  if (!bgmAudio) bgmAudio = createOrGetBgmAudio(currentBgmTrackId);
  const gain = getEffectiveBgmGain();
  if (gain <= 0) {
    bgmUnlocked = true;
    return Promise.resolve(true);
  }
  if (bgmWebSource && bgmWebTrackId === currentBgmTrackId) {
    bgmUnlocked = true;
    applyBgmGainImmediate();
    return Promise.resolve(true);
  }
  if (ctx) {
    // pointerdown / click / touchend の連発による重複開始を1本に集約
    if (ensureBgmInFlight) return ensureBgmInFlight;
    const targetTrack = currentBgmTrackId;
    ensureBgmInFlight = (async () => {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
      } catch (_) {}
      if (ctx.state !== 'running') return false;
      bgmUnlocked = true;
      const playId = currentBgmTrackId || targetTrack;
      if (bgmWebSource && bgmWebTrackId === playId) {
        applyBgmGainImmediate();
        return true;
      }
      if (startWebBgmIfReady(playId, false)) return true;
      const built = await loadSeamlessBgmBuffer(playId, false);
      if (built && currentBgmTrackId === playId && !bgmPausedByBackground && getEffectiveBgmGain() > 0 && !bgmWebSource) {
        return startWebBgmIfReady(playId, false);
      }
      if (!built && currentBgmTrackId === playId && !bgmPausedByBackground && getEffectiveBgmGain() > 0 && !bgmWebSource && bgmAudio) {
        try {
          bgmAudio.volume = getEffectiveBgmGain();
          await bgmAudio.play();
          return true;
        } catch (_) {
          return false;
        }
      }
      return Boolean(bgmWebSource);
    })().finally(() => {
      ensureBgmInFlight = null;
    });
    return ensureBgmInFlight;
  }

  bgmAudio.volume = gain;
  if (!bgmAudio.paused) {
    bgmUnlocked = true;
    return Promise.resolve(true);
  }
  const introOffset = BGM_LOOP_CONFIG[currentBgmTrackId]?.introStart || 0;
  try {
    if ((bgmAudio.currentTime || 0) < introOffset) bgmAudio.currentTime = introOffset;
  } catch (_) {}
  return bgmAudio.play().then(() => {
    bgmUnlocked = true;
    return true;
  }).catch(() => false);
}

/**
 * BGM再生速度制御（仕様変更：ピンチ時等のBGM加速演出は全ゲームで完全廃止し、常に1.0x一定速で再生）
 */
export function setBgmIntensity(_level = 'normal') {
  bgmIntensityLevel = 'normal';
  if (!bgmAudio) return;
  try {
    if (bgmAudio.playbackRate !== 1.0) {
      bgmAudio.playbackRate = 1.0;
    }
    if ('preservesPitch' in bgmAudio) bgmAudio.preservesPitch = true;
  } catch (_) {}
}

/**
 * 【A2】オリジナル・アーケードジングル（BeepBox着想の明るいブラス＆チップチューン和音ファンファーレ）
 * kind: 'cointoss_win' | 'sudden_death' | 'victory_fanfare' | 'milestone'
 */
export function playJingle(kind = 'cointoss_win', volume = 0.52) {
  if (appSettings.masterMuted || appSettings.seVolume <= 0) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t0 = ctx.currentTime;
    const vol = Math.min(0.75, volume * (appSettings.seVolume / 100));

    const playSeq = (notes, wave = 'triangle') => {
      notes.forEach(([hz, offset, dur, gainMul = 1]) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const st = t0 + offset;
        osc.type = wave;
        osc.frequency.setValueAtTime(hz, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(vol * 0.42 * gainMul, st + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, st + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(st);
        osc.stop(st + dur + 0.02);
      });
    };

    if (kind === 'cointoss_win') {
      // 先攻決定の爽快4連ファンファーレ（C5 -> E5 -> G5 -> C6）
      playSeq([
        [523.25, 0.00, 0.11, 0.9],
        [659.25, 0.07, 0.11, 0.95],
        [783.99, 0.14, 0.13, 1.0],
        [1046.50, 0.22, 0.30, 1.15]
      ], 'triangle');
    } else if (kind === 'sudden_death') {
      // サドンデス突入の緊迫3連アラームスティング
      playSeq([
        [440.0, 0.00, 0.11, 1.0],
        [466.16, 0.10, 0.11, 1.0],
        [587.33, 0.21, 0.28, 1.15]
      ], 'sawtooth');
    } else if (kind === 'milestone') {
      // 5m突破・神バランスお祝いアルペジオ
      playSeq([
        [587.33, 0.00, 0.10, 0.85],
        [739.99, 0.06, 0.10, 0.95],
        [880.00, 0.12, 0.12, 1.0],
        [1174.66, 0.19, 0.28, 1.1]
      ], 'triangle');
    } else if (kind === 'victory_fanfare') {
      // 勝利決定の明るいパーティファンファーレ
      playSeq([
        [523.25, 0.00, 0.12, 0.9],
        [659.25, 0.09, 0.12, 0.95],
        [783.99, 0.18, 0.12, 1.0],
        [1046.50, 0.27, 0.14, 1.1],
        [1318.51, 0.37, 0.42, 1.2]
      ], 'triangle');
    }
  } catch (_) {}
}

export function toggleMasterSound() {
  const next = updateAppSettings({ masterMuted: !appSettings.masterMuted });
  return !next.masterMuted;
}

export function isSoundOn() {
  return !appSettings.masterMuted;
}

function pickSoundUrl(key) {
  const list = SOUND_GROUPS[key] || SOUND_GROUPS.pop;
  if (!list || list.length === 0) return null;
  if (list.length === 1) return list[0];
  let idx = Math.floor(Math.random() * list.length);
  if (idx === lastVariantIdx[key]) {
    idx = (idx + 1) % list.length;
  }
  lastVariantIdx[key] = idx;
  return list[idx];
}

// UI操作SEの短時間二重再生防止（pointerdown＋click等でのズレ2重鳴りをシステムレベルで根絶）
const UI_SE_DEDUPE_MS = {
  confirm_big: 220,
  cancel: 180,
  pop: 120,
  cursor: 70
};
const lastUiSePlayedAt = {};

export function playSE(key, volume = 0.85, opts = {}) {
  if (appSettings.masterMuted || appSettings.seVolume <= 0) return;
  const dedupeMs = !opts.force ? UI_SE_DEDUPE_MS[key] : 0;
  if (dedupeMs > 0) {
    const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (nowMs - (lastUiSePlayedAt[key] || -9999) < dedupeMs) return;
    lastUiSePlayedAt[key] = nowMs;
  }
  const url = pickSoundUrl(key);
  if (!url) return;

  const finalVol = Math.min(1, Math.max(0, volume * (appSettings.seVolume / 100)));
  const ctx = getAudioCtx();
  const entry = seWebBuffers[url];

  if (ctx && entry) {
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = entry.buffer;
      if (opts.rate) src.playbackRate.value = opts.rate;

      const cap = SOUND_MAX_DURATION[key];
      const dur = cap ? Math.min(cap, entry.playDuration) : entry.playDuration;

      gain.gain.setValueAtTime(finalVol, ctx.currentTime);
      if (cap && entry.playDuration > cap) {
        const fadeStart = ctx.currentTime + Math.max(0.02, dur - 0.04);
        gain.gain.setValueAtTime(finalVol, fadeStart);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + dur);
      }

      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0, entry.trimOffset, dur);
      return;
    } catch (_) {}
  }

  const base = seHtmlFallback[url];
  if (base) {
    const node = base.cloneNode();
    node.volume = finalVol;
    node.play().catch(() => {});
  }
}

// ペンタトニック上昇音階（ド・レ・ミ・ソ・ラ…：コンボや高積みで中毒性のある快感チャイム！）
const COMBO_PENTATONIC_HZ = [
  523.25, 587.33, 659.25, 783.99, 880.00,
  1046.50, 1174.66, 1318.51, 1567.98, 1760.00, 2093.00
];

/**
 * コンボ数／積み上げ体数に応じて音階が気持ちよく上がっていくマイクロSE（sfxr着想のWebAudio合成・ゼロ遅延）
 */
export function playComboChime(stepIndex = 1, volume = 0.42) {
  if (appSettings.masterMuted || appSettings.seVolume <= 0) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const idx = Math.max(0, Math.min(COMBO_PENTATONIC_HZ.length - 1, Math.floor(stepIndex) - 1));
    const freq = COMBO_PENTATONIC_HZ[idx];
    const t0 = ctx.currentTime;
    const vol = Math.min(0.65, volume * (appSettings.seVolume / 100));

    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.015, t0 + 0.09);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.0, t0);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.26, t0);

    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);

    osc.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(ctx.destination);

    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + 0.26);
    osc2.stop(t0 + 0.26);
  } catch (_) {}
}

/**
 * 実写バカゲー特化のコミカル・フォーリー＆マイクロSE（sfxr / freesound着想のゼロ遅延WebAudio合成）
 * kind: 'balloon_inflate' | 'mochi_squelch' | 'roulette_tick' | 'slide_whistle_fall' | 'crowd_gasp' | 'stamp_pop' | 'sp_charge_max' | 'rot_click'
 */
export function playComicFoley(kind, volume = 0.55) {
  if (appSettings.masterMuted || appSettings.seVolume <= 0) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t0 = ctx.currentTime;
    const vol = Math.min(0.85, volume * (appSettings.seVolume / 100));

    if (kind === 'balloon_inflate') {
      // どすこい太り：風船がプゥゥ〜ッと膨らんでボヨッと決まる！
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, t0);
      lp.frequency.exponentialRampToValueAtTime(1600, t0 + 0.26);
      osc.frequency.setValueAtTime(160, t0);
      osc.frequency.exponentialRampToValueAtTime(520, t0 + 0.24);
      osc.frequency.exponentialRampToValueAtTime(340, t0 + 0.34);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * 0.55, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      osc.connect(lp); lp.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.38);
    } else if (kind === 'mochi_squelch') {
      // ネバネバもちもち床：ベチャッ・ネチョッのバンドパス・スクエルチ音
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, t0);
      osc.frequency.exponentialRampToValueAtTime(92, t0 + 0.14);
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980, t0);
      bp.frequency.exponentialRampToValueAtTime(280, t0 + 0.14);
      bp.Q.value = 3.2;
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * 0.85, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
      osc.connect(bp); bp.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.18);
    } else if (kind === 'roulette_tick') {
      // ルーレットマス：軽快なカラカラ木片クリック
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      const pitch = 880 + Math.random() * 240;
      osc.frequency.setValueAtTime(pitch, t0);
      osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, t0 + 0.032);
      g.gain.setValueAtTime(vol * 0.32, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.038);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.042);
    } else if (kind === 'slide_whistle_fall') {
      // 自爆落下：コミカルな「ヒュ〜…（下降スライドホイッスル）」
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180, t0);
      osc.frequency.exponentialRampToValueAtTime(230, t0 + 0.48);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * 0.52, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.52);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.54);
    } else if (kind === 'crowd_gasp') {
      // 崖際生還・ギリギリ耐え：爽快な3和音キラッと＋歓声風ノイズ
      [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const st = t0 + i * 0.042;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(hz, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(vol * 0.34, st + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.24);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(st); osc.stop(st + 0.26);
      });
    } else if (kind === 'stamp_pop') {
      // スタンプ連打：押すたびにピッチが少し変わって気持ちいいポコッ音
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const baseHz = 420 + (Math.random() - 0.5) * 90;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseHz, t0);
      osc.frequency.exponentialRampToValueAtTime(baseHz * 1.65, t0 + 0.07);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * 0.55, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.095);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.11);
    } else if (kind === 'sp_charge_max') {
      // 必殺SP MAX到達：シャキーン!!（高音スイープ＋パワー和音）
      [587.33, 880, 1174.66].forEach((hz, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const st = t0 + i * 0.035;
        osc.type = 'sawtooth';
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2400, st);
        osc.frequency.setValueAtTime(hz, st);
        osc.frequency.exponentialRampToValueAtTime(hz * 1.12, st + 0.22);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(vol * 0.24, st + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.28);
        osc.connect(lp); lp.connect(g); g.connect(ctx.destination);
        osc.start(st); osc.stop(st + 0.30);
      });
    } else if (kind === 'rot_click') {
      // タワー15°回転：おもちゃ歯車風の心地よい「カチッ」
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(920, t0);
      osc.frequency.exponentialRampToValueAtTime(420, t0 + 0.028);
      g.gain.setValueAtTime(vol * 0.42, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.036);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + 0.04);
    } else if (kind === 'sp_cutin') {
      // 必殺カットイン：「シャキィィーン!!＋重厚パワー和音＋低音ズドン！」
      // 1) 高域金属斬撃フラッシュ
      const slash = ctx.createOscillator();
      const sg = ctx.createGain();
      slash.type = 'sawtooth';
      const shp = ctx.createBiquadFilter();
      shp.type = 'highpass';
      shp.frequency.setValueAtTime(1400, t0);
      slash.frequency.setValueAtTime(1320, t0);
      slash.frequency.exponentialRampToValueAtTime(3520, t0 + 0.14);
      slash.frequency.exponentialRampToValueAtTime(1980, t0 + 0.34);
      sg.gain.setValueAtTime(0.001, t0);
      sg.gain.linearRampToValueAtTime(vol * 0.44, t0 + 0.015);
      sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      slash.connect(shp); shp.connect(sg); sg.connect(ctx.destination);
      slash.start(t0); slash.stop(t0 + 0.40);
      // 2) パワースティング和音
      [220, 329.63, 440, 659.25].forEach((hz, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        const st = t0 + 0.02 + i * 0.018;
        o.type = 'triangle';
        o.frequency.setValueAtTime(hz, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(vol * 0.24, st + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.42);
        o.connect(g); g.connect(ctx.destination);
        o.start(st); o.stop(st + 0.45);
      });
      // 3) 腹に響く低音ズドン
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(150, t0 + 0.03);
      sub.frequency.exponentialRampToValueAtTime(42, t0 + 0.32);
      subG.gain.setValueAtTime(0.001, t0 + 0.03);
      subG.gain.linearRampToValueAtTime(vol * 0.85, t0 + 0.045);
      subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      sub.connect(subG); subG.connect(ctx.destination);
      sub.start(t0 + 0.03); sub.stop(t0 + 0.38);
    } else if (kind === 'sp_launch') {
      // 必殺ショット発射直後（1回だけ鳴る）：「バシュゥゥーン!!」超音速ジェット発射＋ソニックブーム
      const dur = 0.42;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.16));
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(620, t0);
      bp.frequency.exponentialRampToValueAtTime(2800, t0 + 0.07);
      bp.frequency.exponentialRampToValueAtTime(340, t0 + dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, t0);
      ng.gain.linearRampToValueAtTime(vol * 0.92, t0 + 0.014);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      noise.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
      noise.start(t0); noise.stop(t0 + dur + 0.02);

      // ソニックブーム低音キック
      const boom = ctx.createOscillator();
      const bg = ctx.createGain();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(210, t0);
      boom.frequency.exponentialRampToValueAtTime(46, t0 + 0.24);
      bg.gain.setValueAtTime(0.001, t0);
      bg.gain.linearRampToValueAtTime(vol * 0.90, t0 + 0.01);
      bg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      boom.connect(bg); bg.connect(ctx.destination);
      boom.start(t0); boom.stop(t0 + 0.30);

      // 上昇ジェット・レーザー尾
      const jet = ctx.createOscillator();
      const jg = ctx.createGain();
      jet.type = 'sawtooth';
      const jlp = ctx.createBiquadFilter();
      jlp.type = 'lowpass';
      jlp.frequency.setValueAtTime(2600, t0);
      jet.frequency.setValueAtTime(380, t0);
      jet.frequency.exponentialRampToValueAtTime(1520, t0 + 0.14);
      jet.frequency.exponentialRampToValueAtTime(520, t0 + 0.34);
      jg.gain.setValueAtTime(0.001, t0);
      jg.gain.linearRampToValueAtTime(vol * 0.34, t0 + 0.015);
      jg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
      jet.connect(jlp); jlp.connect(jg); jg.connect(ctx.destination);
      jet.start(t0); jet.stop(t0 + 0.38);
    } else if (kind === 'finish_zoom') {
      // スマブラSP撃墜ズーム風：BGMを一瞬ダッキングし、スタジオ品質マスターWAV「バキィィッ!!ズドガァァァン…」をゼロ遅延再生！
      duckBgmTemporarily(0.16, 740, 280);
      const zoomUrl = SOUND_GROUPS.finish_zoom && SOUND_GROUPS.finish_zoom[0];
      if (zoomUrl && (seWebBuffers[zoomUrl] || seHtmlFallback[zoomUrl])) {
        playSE('finish_zoom', Math.min(1.0, volume * 1.05));
        return;
      }

      // フォールバック（WAV未デコード時）：落雷クラック＋重低音ドロップ＋プラズマ衝撃波（キラキラ和音なし）
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(160, t0);
      sub.frequency.exponentialRampToValueAtTime(32, t0 + 0.52);
      subG.gain.setValueAtTime(0.001, t0);
      subG.gain.linearRampToValueAtTime(Math.min(1.0, vol * 1.15), t0 + 0.008);
      subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.72);
      sub.connect(subG); subG.connect(ctx.destination);
      sub.start(t0); sub.stop(t0 + 0.76);

      const nDur = 0.58;
      const nBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * nDur), ctx.sampleRate);
      const nData = nBuf.getChannelData(0);
      for (let i = 0; i < nData.length; i++) {
        const sec = i / ctx.sampleRate;
        const burst = 0.55 + 0.45 * Math.pow(Math.max(0, Math.sin(2 * Math.PI * 110 * sec)), 3);
        nData[i] = (Math.random() * 2 - 1) * Math.exp(-sec / 0.14) * burst;
      }
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = nBuf;
      const nLp = ctx.createBiquadFilter();
      nLp.type = 'lowpass';
      nLp.frequency.setValueAtTime(6800, t0);
      nLp.frequency.exponentialRampToValueAtTime(260, t0 + nDur);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, t0);
      nGain.gain.linearRampToValueAtTime(vol * 1.0, t0 + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.001, t0 + nDur);
      nSrc.connect(nLp); nLp.connect(nGain); nGain.connect(ctx.destination);
      nSrc.start(t0); nSrc.stop(t0 + nDur + 0.02);

      const edge = ctx.createOscillator();
      const eg = ctx.createGain();
      edge.type = 'sawtooth';
      const elp = ctx.createBiquadFilter();
      elp.type = 'lowpass';
      elp.frequency.setValueAtTime(3200, t0);
      elp.frequency.exponentialRampToValueAtTime(340, t0 + 0.14);
      edge.frequency.setValueAtTime(2600, t0);
      edge.frequency.exponentialRampToValueAtTime(190, t0 + 0.12);
      eg.gain.setValueAtTime(0.001, t0);
      eg.gain.linearRampToValueAtTime(vol * 0.48, t0 + 0.004);
      eg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      edge.connect(elp); elp.connect(eg); eg.connect(ctx.destination);
      edge.start(t0); edge.stop(t0 + 0.17);
    } else if (kind === 'turn_switch') {
      // ターン切り替わり（「〇〇のターン！」）：軽快で気持ちいい「シャッ・ポンッ♪」
      const swDur = 0.07;
      const swBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * swDur), ctx.sampleRate);
      const swData = swBuf.getChannelData(0);
      for (let i = 0; i < swData.length; i++) swData[i] = (Math.random() * 2 - 1) * (1 - i / swData.length);
      const swSrc = ctx.createBufferSource();
      swSrc.buffer = swBuf;
      const swHp = ctx.createBiquadFilter();
      swHp.type = 'highpass';
      swHp.frequency.setValueAtTime(1800, t0);
      const swG = ctx.createGain();
      swG.gain.setValueAtTime(vol * 0.26, t0);
      swG.gain.exponentialRampToValueAtTime(0.001, t0 + swDur);
      swSrc.connect(swHp); swHp.connect(swG); swG.connect(ctx.destination);
      swSrc.start(t0); swSrc.stop(t0 + swDur + 0.01);

      [659.25, 987.77].forEach((hz, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        const st = t0 + i * 0.055;
        o.type = 'triangle';
        o.frequency.setValueAtTime(hz, st);
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(vol * 0.42, st + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.14);
        o.connect(g); g.connect(ctx.destination);
        o.start(st); o.stop(st + 0.16);
      });
    }
  } catch (_) {}
}

function stopCurrentVoice() {
  if (currentVoiceSource) {
    try { currentVoiceSource.stop(); } catch (_) {}
    currentVoiceSource = null;
    currentVoiceGain = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
}

export function announceAction(clipKey, fallbackText = '', opts = {}) {
  const now = performance.now();
  const minGap = opts.minGapMs ?? 0;
  if (minGap > 0 && now - lastVoiceTime < minGap) return;
  lastVoiceTime = now;

  if (fallbackText && voiceSubtitleListener) {
    voiceSubtitleListener(fallbackText, clipKey);
  }

  if (!COMMENTARY_VOICE_ENABLED || appSettings.masterMuted || appSettings.voiceVolume <= 0) return;

  if (opts.interrupt !== false) {
    stopCurrentVoice();
  }

  const vGain = Math.min(1.25, Math.max(0, (appSettings.voiceVolume / 100) * 1.15));
  const entry = voiceBuffers[clipKey];
  const ctx = getAudioCtx();
  if (entry && ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.playbackRate.value = entry.rate;

    // 暑苦しいスポーツ実況・リングアナ風PAサウンドチェーン（プレゼンス強調＋音圧コンプ＋ほのかなアリーナ反響）
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2800;
    presence.Q.value = 1.1;
    presence.gain.value = 4.5;

    const warmLow = ctx.createBiquadFilter();
    warmLow.type = 'peaking';
    warmLow.frequency.value = 210;
    warmLow.Q.value = 1.0;
    warmLow.gain.value = 3.0;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.12;

    const gain = ctx.createGain();
    gain.gain.value = vGain;

    // わずかなアリーナマイク反響（55msスラップバック）
    const delay = ctx.createDelay(0.2);
    delay.delayTime.value = 0.052;
    const echoGain = ctx.createGain();
    echoGain.gain.value = 0.16;

    src.connect(warmLow);
    warmLow.connect(presence);
    presence.connect(comp);
    comp.connect(gain);
    gain.connect(ctx.destination);
    gain.connect(delay);
    delay.connect(echoGain);
    echoGain.connect(ctx.destination);

    currentVoiceSource = src;
    currentVoiceGain = gain;
    src.start(0, entry.trimOffset);
    return;
  }

  if (fallbackText) {
    speakFastBrowserVoice(fallbackText, false);
  }
}

export function speakFastBrowserVoice(text, notifyBubble = true) {
  if (notifyBubble && text && voiceSubtitleListener) {
    voiceSubtitleListener(text, 'custom');
  }
  if (!COMMENTARY_VOICE_ENABLED || appSettings.masterMuted || appSettings.voiceVolume <= 0) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    if (!preferredBrowserVoice) pickBestBrowserJapaneseVoice();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    if (preferredBrowserVoice) u.voice = preferredBrowserVoice;
    u.rate = 1.58;
    u.pitch = 1.15;
    u.volume = Math.min(1, Math.max(0, appSettings.voiceVolume / 100));
    window.speechSynthesis.speak(u);
  } catch (_) {}
}
