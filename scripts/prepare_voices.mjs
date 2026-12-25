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

  // GAME 02 ぐらぐらタワーバトル
  bridge_drop: '投下ァ！',
  bridge_finish: 'フィニッシュゥ！決着だァ！',

  // GAME 03 真顔ハリセン大乱闘
  harisen_hit: '巨大ハリセン炸裂ゥ！スパーンと顔面直撃だァ！',
  danger: '危険域ッ！次の一発で吹っ飛ぶゾォ！',
  dropkick: '顔面ドロップキックゥ！',
  rag_round: '一本先取だァ！次いくゾォ！',

  // GAME 05 増殖！ニセモノキャラさがし
  clone_found: '本物発見だァ！次の群衆が来るゾォ！'
};

async function tryVoicevox(text, outFile) {
  const qRes = await fetch(`http://127.0.0.1:50021/audio_query?text=${encodeURIComponent(text)}&speaker=13`, {
    method: 'POST',
    signal: AbortSignal.timeout(1200)
  });
  if (!qRes.ok) throw new Error('no voicevox');
  const query = await qRes.json();
  query.speedScale = 1.35;
  query.pitchScale = 0.03;
  query.intonationScale = 1.35;
  const sRes = await fetch(`http://127.0.0.1:50021/synthesis?speaker=13`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query)
  });
  if (!sRes.ok) throw new Error('synth fail');
  const buf = Buffer.from(await sRes.arrayBuffer());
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
  const manifestPath = path.join(voiceDir, 'manifest.json');
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { files: {}, engine: 'none' };

  const needsRebuild = existingManifest.version !== VOICE_SCRIPT_VERSION;
  const missingKeys = needsRebuild
    ? Object.keys(CLIPS)
    : Object.keys(CLIPS).filter((k) => {
        const f = existingManifest.files?.[k];
        return !f || !fs.existsSync(path.join(voiceDir, f));
      });

  if (missingKeys.length === 0) {
    console.log(`[Voice] 実況ボイス音源キャッシュ確認OK（全${Object.keys(CLIPS).length}ワード準備済み）`);
    return;
  }

  console.log(`[Voice] 熱血スポーツ実況ボイス音源（${missingKeys.length}種類）を自動生成しています...`);

  // Check engines
  let useVoicevox = false;
  try {
    const ping = await fetch('http://127.0.0.1:50021/version', { signal: AbortSignal.timeout(700) });
    if (ping.ok) useVoicevox = true;
  } catch (_) {}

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
    if (useVoicevox) {
      const fname = `${key}.wav`;
      try {
        await tryVoicevox(phrase, path.join(voiceDir, fname));
        filesMap[key] = fname;
        continue;
      } catch (_) {}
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

  fs.writeFileSync(manifestPath, JSON.stringify({ version: VOICE_SCRIPT_VERSION, engine: usedEngine, files: filesMap }, null, 2));
  console.log(`[Voice] 実況ボイス準備完了！(engine: ${usedEngine})`);
}

main().catch(() => {
  console.log('[Voice] ブラウザ内蔵ニューラル音声モードで起動します。');
});
