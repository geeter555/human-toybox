const SOUND_GROUPS = {
  // UI System Sounds (効果音ラボ)
  pop: ['/assets/audio/ui_click.mp3'],
  confirm_big: ['/assets/audio/ui_confirm_big.mp3'],
  cursor: ['/assets/audio/ui_cursor.mp3'],
  cancel: ['/assets/audio/ui_cancel.mp3'],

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

const BGM_SRC = '/assets/audio/bgm_athletic.mp3'; // OpenTracks: MAKOOTO「どうぶつ大運動会」
const SETTINGS_STORAGE_KEY = 'nb_app_settings_v27';

export const DEFAULT_APP_SETTINGS = {
  masterMuted: false,
  bgmVolume: 60,         // 0..100
  seVolume: 85,          // 0..100
  voiceVolume: 90,       // 0..100
  screenShake: true      // true | false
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
    screenShake: raw.screenShake !== undefined ? Boolean(raw.screenShake) : DEFAULT_APP_SETTINGS.screenShake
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
  return (appSettings.bgmVolume / 100) * 0.38;
}

function applyLiveAudioVolumes() {
  if (bgmAudio) {
    const gain = getEffectiveBgmGain();
    bgmAudio.volume = Math.min(1, Math.max(0, gain));
    if (gain <= 0) {
      if (!bgmAudio.paused) bgmAudio.pause();
    } else if (bgmUnlocked && bgmAudio.paused) {
      bgmAudio.play().catch(() => {});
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
  const uniqueUrls = new Set();
  Object.values(SOUND_GROUPS).forEach((arr) => arr.forEach((u) => uniqueUrls.add(u)));

  uniqueUrls.forEach((url) => {
    const a = new Audio(url);
    a.preload = 'auto';
    seHtmlFallback[url] = a;
  });

  bgmAudio = new Audio(BGM_SRC);
  bgmAudio.loop = true;
  bgmAudio.preload = 'auto';
  bgmAudio.volume = getEffectiveBgmGain();

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    pickBestBrowserJapaneseVoice();
    window.speechSynthesis.onvoiceschanged = pickBestBrowserJapaneseVoice;
  }

  const ctx = getAudioCtx();
  if (ctx) {
    // Decode all SE files into zero-latency trimmed WebAudio buffers
    Promise.all(
      Array.from(uniqueUrls).map(async (url) => {
        try {
          const r = await fetch(url);
          if (!r.ok) return;
          const arr = await r.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          const trimOffset = detectFirstSoundOffset(decoded, 0.014);
          const playDuration = detectActiveDuration(decoded, trimOffset, 0.006);
          seWebBuffers[url] = { buffer: decoded, trimOffset, playDuration };
        } catch (_) {}
      })
    ).catch(() => {});
  }

  // Decode pre-generated announcer voice clips if present
  try {
    const res = await fetch('/assets/audio/voice/manifest.json', { cache: 'no-store' });
    if (!res.ok) return;
    const manifest = await res.json();
    voiceEngineType = manifest.engine || 'google-neural';
    if (!ctx || !manifest.files) return;

    const rateBoost = voiceEngineType === 'google-neural' ? 1.28 : (voiceEngineType === 'voicevox' ? 1.0 : 1.05);
    await Promise.all(
      Object.entries(manifest.files).map(async ([clipKey, filename]) => {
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
      })
    );
  } catch (_) {}
}

export function ensureBGM() {
  bgmUnlocked = true;
  getAudioCtx();
  if (!bgmAudio) return;
  const gain = getEffectiveBgmGain();
  bgmAudio.volume = gain;
  if (gain <= 0) return;
  if (bgmAudio.paused) bgmAudio.play().catch(() => {});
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

export function playSE(key, volume = 0.85, opts = {}) {
  if (appSettings.masterMuted || appSettings.seVolume <= 0) return;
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

  if (appSettings.masterMuted || appSettings.voiceVolume <= 0) return;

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
  if (appSettings.masterMuted || appSettings.voiceVolume <= 0) return;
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
