import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const voiceDir = path.join(__dirname, '..', 'public', 'assets', 'audio', 'voice');
fs.mkdirSync(voiceDir, { recursive: true });

const CLIPS = {
  title_call: 'ヒューマントイボックス！',
  mode_single: 'シングルプレイ！',
  mode_multi: 'マルチプレイ！',
  prep_ohajiki: 'おはじきスマッシュ！',
  prep_bridge: '組体操ブリッジ！',
  prep_ragdoll: 'ラグドール乱闘！',
  prep_gp: '三本勝負、人間グランプリ！',
  entry_done: 'マイ人間、参戦決定！',
  ready: 'レディ！',
  go: 'ゴーッ！',
  shot: '発射ァ！',
  clash_1: '激突ゥ！',
  clash_2: '大回転！',
  clash_3: 'ナイスヒット！',
  bumper: '大反射！',
  bridge_drop: '投下！',
  bridge_link: 'ガッチリ連結！',
  bridge_clear: 'ブリッジ完成！ゴール！',
  bridge_fail: '崩落ゥ！失敗！',
  dropkick: 'ドロップキック！',
  danger: '危険域ッ！吹っ飛ぶぞ！',
  ringout_win: '場外ッ！あなたの勝ち！',
  ringout_lose: '場外ッ！やられたァ！',
  wall_break: 'クッション破壊！穴が開いたぞ！',
  wall_repair: 'クッション修復！壁が戻ったぞ！',
  dash_boost: 'ダッシュ加速！',
  sp_ready: '必殺ゲージ満タン！チャンスだ！',
  sp_fire: '一発逆転！必殺スマッシュ！',
  simul_fire: 'せーの、一斉発射ァ！',
  finish_blow: '決定的瞬間！フィニッシュブロー！',
  hurry_up: '急げ急げ！残り三秒！',
  self_destruct: '誰も触ってないのに自分で落ちていったァ！',
  banana_slip: 'バナナでツルッと大回転！',
  harisen_hit: '巨大ハリセンでスパーン！',
  bunshin_cast: '分身の術！人間が増殖したぞ！',
  happening_event: 'ハプニングラウンド発動！',
  chaos_onehit: '一撃必殺、超吹っ飛びモード！かすったら即場外だ！',
  chaos_hell: 'ギミック地獄モード！罠だらけの大惨事だ！',
  chaos_raid: '巨大ボスレイド戦！みんなで配信者ボスを討伐せよ！',
  chaos_100: '百人斬りチャレンジ開始！どこまで勝ち抜けるか！',
  raid_boss_down: '巨大ボス討伐成功！リスナー軍団の大勝利！',
  slash_milestone: '大記録達成！まだまだ斬りまくれ！',
  prep_wallhole: 'カベ穴シルエット抜け！',
  prep_findclone: '増殖！ニセモノ人間さがし！',
  stock_hit: 'ワンダウン！まだまだ勝負はこれから！',
  round_get_p1: 'ワンピー、ラウンド獲得！',
  round_get_p2: '相手がラウンド獲得！',
  match_point: 'マッチポイント！あと一勝で決着だ！',
  next_round: 'ネクストラウンド、ファイト！',
  last_stock: 'ラストワン！決着をつけろ！',
  item_get: 'アイテム発動！チャンスだ！',
  climax_open: 'ラスト三十秒！クッション全崩壊！',
  time_up: 'タイムアップ！判定決着！',
  gp_champ: 'グランプリ総合優勝！おめでとう！'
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
  const { audioStream } = ttsInstance.toStream(text, { rate: '+34%', pitch: '+6Hz', volume: '+10%' });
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

  const missingKeys = Object.keys(CLIPS).filter((k) => {
    const f = existingManifest.files?.[k];
    return !f || !fs.existsSync(path.join(voiceDir, f));
  });

  if (missingKeys.length === 0) {
    console.log('[Voice] 実況ボイス音源キャッシュ確認OK（全24ワード準備済み）');
    return;
  }

  console.log(`[Voice] リアル実況ボイス音源（${missingKeys.length}種類）を自動生成しています...`);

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

  const filesMap = { ...(existingManifest.files || {}) };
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

  fs.writeFileSync(manifestPath, JSON.stringify({ engine: usedEngine, files: filesMap }, null, 2));
  console.log(`[Voice] 実況ボイス準備完了！(engine: ${usedEngine})`);
}

main().catch(() => {
  console.log('[Voice] ブラウザ内蔵ニューラル音声モードで起動します。');
});
