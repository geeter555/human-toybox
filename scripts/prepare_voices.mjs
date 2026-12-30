import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const voiceDir = path.join(__dirname, '..', 'public', 'assets', 'audio', 'voice');
fs.mkdirSync(voiceDir, { recursive: true });

const VOICE_SCRIPT_VERSION = 2;

const CLIPS = {
  // 設定テスト
  voice_test: '音量バッチリ！',

  // GAME 01 おはじきスマッシュ（熱血スポーツ・リングアナ実況）
  shot: '発射ァ！',
  sp_fire: '必殺スマッシュ発射ァ！',
  sp_ready: '必殺エスピーマックスだァ！',
  clash_1: '激突ゥ！',
  clash_2: 'ゴロゴロ大回転ッ！',
  clash_3: 'ナイスヒットォ！',
  clash_cancel: 'ウォォォ！正面衝突で相殺クラッシュだァ！',
  sp_hit: '必殺スマッシュ炸裂ゥ！',
  finish_blow: '渾身のフィニッシュブロォォー！',
  wall_break: '壁壊れちゃったヨォー！',
  item_big: 'でかすぎィ！',
  item_speed: '次の発射が爆速ゥ！',
  bunshin_cast: '分身だァ！',
  item_heal: '完全回復、元気ハツラツゥ！',
  item_sp_max: '必殺ゲージ満タンだぜェェ！',
  miracle_save: '崖際ギリギリ、奇跡の生還だァ！',
  hurry_up: '急げ！残り3秒だァ！',
  climax_open: 'サドンデス突入ゥ！全クッション崩壊、リング縮小だァ！',
  self_destruct: 'これは恥ずかしィィーー！',
  slash_next: '次の刺客が来るゾォ！',
  slash_milestone: 'スゲェェ！大記録達成だァ！',

  // GAME 02 ぐらぐらバランスタワー
  bridge_drop: '投下ァ！',
  bridge_finish: 'フィニッシュゥ！決着だァ！',

  // GAME 03 ぼこすかタイマンバトル
  harisen_hit: '巨大ハリセン炸裂ゥ！スパーンと顔面直撃だァ！',
  danger: '危険域ッ！次の一発で吹っ飛ぶゾォ！',
  dropkick: '顔面ドロップキックゥ！',
  rag_round: '一本先取だァ！次いくゾォ！',

  // GAME 05 ぞろぞろニセモノかくれんぼ
  clone_found: '本物発見だァ！次の群衆が来るゾォ！'
};

const VOICEVOX_BASE = process.env.VOICEVOX_URL || 'http://127.0.0.1:50021';

function parseCliOptions(argv) {
  const opts = {
    forceVoicevox: argv.includes('--voicevox'),
    forceRebuild: argv.includes('--force') || argv.includes('--voicevox'),
    speakerSpec: process.env.VOICEVOX_SPEAKER || '',
    speedScale: 1.26,
    pitchScale: 0.03,
    intonationScale: 1.45,
    volumeScale: 1.15
  };
  for (const arg of argv) {
    if (arg.startsWith('--speaker=')) opts.speakerSpec = arg.slice('--speaker='.length).trim();
    else if (arg.startsWith('--speed=')) opts.speedScale = Number(arg.slice('--speed='.length)) || opts.speedScale;
    else if (arg.startsWith('--pitch=')) opts.pitchScale = Number(arg.slice('--pitch='.length));
    else if (arg.startsWith('--intonation=')) opts.intonationScale = Number(arg.slice('--intonation='.length)) || opts.intonationScale;
  }
  return opts;
}

async function resolveVoicevoxSpeaker(speakerSpec) {
  // 数値ID直接指定（例: --speaker=81）
  if (speakerSpec && /^\d+$/.test(speakerSpec)) {
    const id = Number(speakerSpec);
    return { id, label: `ID:${id}` };
  }
  const res = await fetch(`${VOICEVOX_BASE}/speakers`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`speakers HTTP ${res.status}`);
  const speakers = await res.json();

  const findMatch = (spec) => {
    const [rawName, rawStyle] = spec.split(/[:：]/).map((s) => (s || '').trim());
    const sp = speakers.find((s) => s.name === rawName || s.name.includes(rawName));
    if (!sp || !Array.isArray(sp.styles) || !sp.styles.length) return null;
    let st = null;
    if (rawStyle) {
      st = sp.styles.find((x) => x.name === rawStyle || x.name.includes(rawStyle));
    }
    if (!st) {
      st =
        sp.styles.find((x) => x.name.includes('熱血')) ||
        sp.styles.find((x) => x.name.includes('喜び')) ||
        sp.styles.find((x) => x.name === 'ノーマル') ||
        sp.styles[0];
    }
    return { id: st.id, label: `${sp.name}（${st.name} / ID:${st.id}）` };
  };

  if (speakerSpec) {
    const custom = findMatch(speakerSpec);
    if (custom) return custom;
    console.warn(`[Voice] 指定話者「${speakerSpec}」が見つからなかったため、おすすめ熱血話者を自動選択します。`);
  }

  // デフォルト優先順：熱血リングアナ向け話者
  const presets = ['青山龍星:熱血', '青山龍星:ノーマル', '剣崎雌雄:ノーマル', '玄野武宏:喜び', '玄野武宏:ノーマル'];
  for (const p of presets) {
    const hit = findMatch(p);
    if (hit) return hit;
  }
  const first = speakers[0]?.styles?.[0];
  return first ? { id: first.id, label: `${speakers[0].name}（${first.name} / ID:${first.id}）` } : { id: 13, label: '青山龍星（ID:13）' };
}

async function tryVoicevox(text, outFile, speakerId, tune) {
  const qRes = await fetch(`${VOICEVOX_BASE}/audio_query?text=${encodeURIComponent(text)}&speaker=${speakerId}`, {
    method: 'POST',
    signal: AbortSignal.timeout(20000)
  });
  if (!qRes.ok) throw new Error(`audio_query HTTP ${qRes.status}`);
  const query = await qRes.json();
  query.speedScale = tune.speedScale;
  query.pitchScale = tune.pitchScale;
  query.intonationScale = tune.intonationScale;
  query.volumeScale = tune.volumeScale;
  query.prePhonemeLength = 0.04;
  query.postPhonemeLength = 0.06;
  const sRes = await fetch(`${VOICEVOX_BASE}/synthesis?speaker=${speakerId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query),
    signal: AbortSignal.timeout(45000)
  });
  if (!sRes.ok) throw new Error(`synthesis HTTP ${sRes.status}`);
  const buf = Buffer.from(await sRes.arrayBuffer());
  if (buf.length < 256) throw new Error('empty wav');
  fs.writeFileSync(outFile, buf);
}

async function tryEdgeNeural(ttsInstance, text, outFile) {
  const { audioStream } = ttsInstance.toStream(text, { rate: '+38%', pitch: '+10Hz', volume: '+20%' });
  const chunks = [];
  await new Promise((resolve, reject) => {
    audioStream.on('data', (c) => chunks.push(Buffer.from(c)));
    audioStream.on('end', resolve);
    audioStream.on('error', reject);
  });
  const buf = Buffer.concat(chunks);
  if (buf.length < 256) throw new Error('empty edge stream');
  fs.writeFileSync(outFile, buf);
}

async function tryGoogleTTS(text, outFile) {
  const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 256) throw new Error('empty tts');
  fs.writeFileSync(outFile, buf);
}

async function main() {
  const opts = parseCliOptions(process.argv.slice(2));
  const manifestPath = path.join(voiceDir, 'manifest.json');
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { files: {}, engine: 'none' };

  const needsRebuild = opts.forceRebuild || existingManifest.version !== VOICE_SCRIPT_VERSION;
  const missingKeys = needsRebuild
    ? Object.keys(CLIPS)
    : Object.keys(CLIPS).filter((k) => {
        const f = existingManifest.files?.[k];
        return !f || !fs.existsSync(path.join(voiceDir, f));
      });

  if (missingKeys.length === 0) {
    console.log(`[Voice] 実況ボイス音源キャッシュ確認OK（全${Object.keys(CLIPS).length}ワード / engine: ${existingManifest.engine || 'unknown'}）`);
    return;
  }

  // Check VOICEVOX engine on localhost:50021
  let useVoicevox = false;
  let vvSpeaker = null;
  try {
    const ping = await fetch(`${VOICEVOX_BASE}/version`, { signal: AbortSignal.timeout(opts.forceVoicevox ? 8000 : 1200) });
    if (ping.ok) {
      vvSpeaker = await resolveVoicevoxSpeaker(opts.speakerSpec);
      useVoicevox = true;
    }
  } catch (err) {
    if (opts.forceVoicevox) {
      console.error(`[Voice] VOICEVOX接続エラー詳細: ${err?.message || err}`);
    }
  }

  if (opts.forceVoicevox && !useVoicevox) {
    console.error('[Voice] VOICEVOX が起動していないため生成できませんでした。');
    console.error('[Voice] 先にPCで VOICEVOX アプリを起動した状態で、もう一度 `npm run voices:voicevox` を実行してください！');
    process.exitCode = 1;
    return;
  }

  if (useVoicevox && vvSpeaker) {
    console.log(`[Voice] VOICEVOX（${vvSpeaker.label}）で熱血スポーツ実況ボイス（全${missingKeys.length}種類）を生成中...`);
  } else {
    console.log(`[Voice] 熱血スポーツ実況ボイス音源（${missingKeys.length}種類）を自動生成しています...`);
  }

  let edgeTts = null;
  if (!useVoicevox) {
    try {
      const mod = await import('msedge-tts');
      const MsEdgeTTS = mod.MsEdgeTTS || mod.default?.MsEdgeTTS;
      const OUTPUT_FORMAT = mod.OUTPUT_FORMAT || mod.default?.OUTPUT_FORMAT;
      if (MsEdgeTTS && OUTPUT_FORMAT) {
        edgeTts = new MsEdgeTTS();
        await edgeTts.setMetadata('ja-JP-KeitaNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      }
    } catch (_) {
      edgeTts = null;
    }
  }

  const filesMap = needsRebuild ? {} : { ...(existingManifest.files || {}) };
  let usedEngine = useVoicevox ? 'voicevox' : edgeTts ? 'edge-neural' : 'google-neural';

  for (const key of missingKeys) {
    const phrase = CLIPS[key];
    if (useVoicevox && vvSpeaker) {
      const fname = `${key}.wav`;
      try {
        await tryVoicevox(phrase, path.join(voiceDir, fname), vvSpeaker.id, opts);
        filesMap[key] = fname;
        console.log(`  ✔ ${key} -> ${fname}（「${phrase}」）`);
        continue;
      } catch (e) {
        console.warn(`  ⚠ VOICEVOX生成スキップ (${key}): ${e.message}`);
        if (opts.forceVoicevox) continue;
      }
    }
    const fname = `${key}.mp3`;
    const target = path.join(voiceDir, fname);
    if (edgeTts) {
      try {
        await tryEdgeNeural(edgeTts, phrase, target);
        filesMap[key] = fname;
        continue;
      } catch (_) {
        edgeTts = null;
        usedEngine = 'google-neural';
      }
    }
    try {
      await tryGoogleTTS(phrase, target);
      filesMap[key] = fname;
    } catch (_) {
      // Offline fallback handled cleanly in browser
    }
  }

  const nextManifest = {
    version: VOICE_SCRIPT_VERSION,
    engine: usedEngine,
    ...(vvSpeaker ? { speaker: vvSpeaker.label } : {}),
    files: filesMap
  };
  fs.writeFileSync(manifestPath, JSON.stringify(nextManifest, null, 2));
  console.log(`[Voice] 実況ボイス準備完了！(engine: ${usedEngine}${vvSpeaker ? ` / ${vvSpeaker.label}` : ''})`);
}

main().catch(() => {
  console.log('[Voice] ブラウザ内蔵ニューラル音声モードで起動します。');
});
