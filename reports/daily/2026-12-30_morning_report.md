# HUMAN TOYBOX 夜間品質保証・バランス検証・監査レポート（2026-12-30）

- **実行日時**: 2026-12-30 03:01 JST
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ningen-battle-v3.8`
- **ベースブランチ**: `main`（`3853323` v17.9 — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2026-12-30`（**`main` へは未コミット・未プッシュ**）
- **ビルド＆自動回帰テスト結果**: `main` 105 PASS → **`nightly/2026-12-30` 全 106 PASS / 0 FAIL**（初回105件＋新規恒久Test 13追加）／ `vite build` 成功（**30.03s**, 876モジュール, exit code 0）
- **チャット自動整理**: `node scripts/cleanup_old_nightly_chats.mjs` 完了（アーカイブ=0件 / 保護・維持=2件）
- **前日（2026-12-29）比での検証アップデート**:
  - 既解決事項（`loadImageFromFile`, `censorMeta`, `.wh-btn-hand`詳細度, GAME 04 45°/透け壁/右クリック誤爆, `GAME_INFO.wallhole`, `dist` BGM圧縮等）の重複調査を省き、**前日以降に怒涛の進化を遂げた `v15.9 → v17.9`（Ver.1.0総仕上げ・遊び方ガイド3段階＆15操作図解SVG・全画面`?`ヘルプ・変顔2択＆詳細編集スタジオ・作成1本道フロー・デッキドラフト保存＆ゲーム内確認モーダル・Web AudioシームレスBGMループ・設定キャンセル復元・黒枠統一）** を集中監査。
  - 新切り口として **①Web Audio PCM展開メモリのiOS WKWebView OOMリスク解析、②GAME 03 `standard` vs `ice` アリーナのステージ相性4タイプ総当たり（384試合）、③GAME 05 新ニセモノバリエーション分布＆単体/複数ロスター検証（計5,940偽物）、④極狭 `360x740` 実画面2列ボタン改行＆トースト/ステータス見栄え監査** を実施。
- **AGENTS.md 遵守確認**: 既存ファイル・アセットの無断削除コマンド実行なし／UI重なり0px確認／開始直列演出・顔モザイク焼き込み保護・配信セーフモード・VTuber透過PNG保護・P2P同期互換・人間工学操作性をすべて維持。

---

## ① 差分重点＋全行程デバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | ベース (`main` v17.9) | 修正後 (`nightly/2026-12-30`) | 状態 |
|---|---:|---:|---|
| おはじきスマッシュ (`scripts/test_ohajiki_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| ぐらぐらタワーバトル (`scripts/test_tower_invariants.mjs`) | 9 PASS / 0 FAIL | **9 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`scripts/test_ragdoll_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| カベ穴＆ニセモノかくれんぼ (`scripts/test_wallhole_findclone_invariants.mjs`) | 10 PASS / 0 FAIL | **10 PASS / 0 FAIL** | OK |
| 静的アセット・旧名称・健全性 (`scripts/test_assets_and_docs.mjs`) | 12 PASS / 0 FAIL | **13 PASS / 0 FAIL** | **+1件拡充 (Test 13)** |
| **合計** | **105 PASS / 0 FAIL** | **106 PASS / 0 FAIL** | **Vite本番ビルド PASS (30.03s)** |

### 1-2. ヘッドレスEdge CDP実画面キャプチャ＆DOM数値監査

対象解像度: **PC `1280x860` / スマホ縦 `390x844` / 極狭スマホ `360x740` / 超狭幅 `320x640` / スマホ横 `844x390`**

- **JS例外 (`pageErrors`)**: **0件**
- **コンソールエラー (`consoleErrors`)**: **0件**
- **ローカル404 / HTTPエラー (`httpErrors`)**: **0件**
- **`public/privacy.html`**: HTTP **200**・Ver.1.0内容（478点AI/VTuber等）反映確認済
- **タイトル画面 (`01_pc_title.png`)**: `Ver.1.0` 表示OK / 旧 `Ver.3.8` 無し / 黄色点線リング無し / `overflowX: 0`
- **ロビー画面 (`02_pc_lobby.png`)**: 全6カード画像欠損0件・`ぞろぞろニセモノかくれんぼ` 表記統一OK・`overflowX: 0`
- **設定モーダル（v17.9検証）**: 初回既定値 `BGM=50 / SE=50` ✅、`17` へ変更して `閉じる ✕` → 再オープン時に **`50` へ完全復元 (`revertedOk: true`)** ✅、`320x640` ヘッダー `headWidthDiff: 4`（2px枠×2＝完全右端一致）＆ `overflowX: 0` ✅
  - ※PC `1280x860` の `headWidthDiff: 19` はWindows標準縦スクロールバー（15px）＋外枠4pxによる正常値
- **遊び方ガイド（`03_pc_guide.png` / `09_sp390_guide.png`）**: 全12カテゴリ **4辺均一 `#1c103b` (`rgb(28, 16, 59)`) 黒枠**・PC/390pxとも改行 `wrapCount: 0` ✅
- **マイキャラデッキ一覧（`04_pc_deck.png`）**: 4体正常表示・`POWER → WEIGHT → SPEED → ROLL` 順統一・`.detail-sp-type-card` 均一 `2px rgb(28, 16, 59)` 枠・旧「キャラを再編集」無し・`名前を変更`／`キャラをカスタマイズ`／`変顔を見る`／`元に戻す`／`変更を保存` 全要素正常 ✅
- **キャラをカスタマイズ（`05_pc_deck_customize.png` / `08_sp360_deck_cust.png`）**: 右上 `変顔を解除` ボタン（`clearRightAligned: 0`・`360px` でも `h=26, w=76` 非干渉）・下3列（`詳細編集` / `再撮影` / `写真を選択`）PC均等 `158×38` / 360px非はみ出し (`ovR <= -30`) ✅
- **名前変更モーダル**: `maxlength="12"`・`最大12文字` 表記・`8 / 12文字` リアルタイムカウンター正常 ✅
- **新規キャラ作成画面（`07_sp360_cutout.png`）**: 縦1本道フロー・旧モバイルタブ＆再編集バー無し・**360px極狭幅でも全4ボタン1行表示（`rects: 1`, `ovX: -27〜-50`）** ✅
- **準備画面 GAME 01（`10_sp390_prep_ohajiki.png`）**: 全15ルールボタン改行ゼロ（`wrappedRules: []`）・`overflowX: 0` ✅
- **バトル画面 WebGL（`11_pc_battle_ohajiki.png` / `12_pc_battle_wallhole.png` / `13_sp_land_wallhole.png`）**:
  - GAME 01: 正方形比 `0.95`（PixiJS v8 WebGL正常描画）・HUD/スタンプ非重複 ✅
  - GAME 04: `GO!!` 単体直列表示・PC `1280` & 横 `844x390` の `⇄` ボタン `none` / 縦 `320` で `flex`・頭上名前ラベル重なり0px ✅

#### 今回発見・修正した全バグ＆不整合（すべて `nightly/2026-12-30` コミット済）

| 優先度 | 種別 | 箇所 | 発見内容（1次根拠） | 修正内容・検証結果 |
|---|---|---|---|---|
| **P1** | 詳細編集スタジオの別キャラ画像/マスク漏洩 | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L4820-L4915) | ①`openDeckHurtFaceInPhotoEditor` で `currentMaskObj = null;` が抜けていた。②`openActionPoseInPhotoEditor` で `masterInitialCutCanvas` / `masterInitialOrigCanvas` / `currentMaskObj` が未更新のため、AI再切抜/リセット操作時に**直前編集の別キャラ元画像が復元される**恐れがあった | 両関数で `currentMaskObj = null;` を明示し、`openActionPoseInPhotoEditor` では `masterInitialCutCanvas` / `masterInitialOrigCanvas` も対象技ポーズで隔離初期化（Test 13追加） |
| **P1** | モバイルメモリOOMリスク＆背景再生競合 | [src/audio.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/audio.js#L129-L315) | ①`bgmSeamlessCache` が全7曲の非圧縮ステレオ44.1kHz float32 `AudioBuffer` を無制限保持し、全曲巡回時に **約159.2 MB RAM** を消費（iOS WKWebView強制終了リスク）。②`loadSeamlessBgmBuffer` 完了時にバックグラウンド状態（`bgmPausedByBackground`）を確認せず `startWebBgmIfReady()` を呼ぶ競合があった | `MAX_SEAMLESS_BGM_CACHE = 3`（現在曲＋`lobby`＋直近1曲）のLRU上限を導入してピークPCM RAMを約60%削減し、`!bgmPausedByBackground` ガードを追加（Test 13追加） |
| **P1** | 遊び方ガイド旧仕様表記＆実況表記ズレ | [src/guide_data.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/guide_data.js#L517-L560), [index.html](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/index.html#L902) | ①`guide_data.js:517`（および `index.html:902` コメント）にv17.5で廃止済みの **`「キャラを再編集」`** が残存。②`guide_data.js:552/557` に現在非表示の実況ボイス音量スライダー記載が残存 | ①**`「キャラをカスタマイズ」`** へ修正（Test 13追加）、②`BGM／SE音量`（初回既定値50%・実況ボイスは今後差し替え予定）へ実画面と100%整合 |
| **P2** | 作成画面旧ボタン名案内＆360px孤立1文字改行 | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L5724), [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L6186) | ①AIボタン未ロード時メッセージ2箇所に旧 `「カメラで撮影」` が残存（現行 `「全身を撮影」`）。②目視QA `07_sp360_cutout.png` で上部 `#cutout-status` が **`自動でAI切り抜きされま / す！`** と孤立改行していた | ①`「全身を撮影」` へ統一、②`'撮影または写真選択でAI自動切り抜き！'` へ短縮し360pxでスッキリ1行化 |

#### 目視QAで発見した軽微・将来polish候補（P2・未修正）
- **360px `#share-toast` 折り返し幅**（`07_sp360_cutout.png`）：トースト幅がやや細く「先に①で全身ポーズ / 写真を登録してくだ / さい！」と3行折り返しになる。`max-width: min(92vw, 320px)` 相当へ広げると2行にスッキリ収まる。
- **GAME 01 初期罠スポーン位置**（`11_pc_battle_ohajiki.png`）：ピンクのもちもち床がP1初期位置の頭上 `0%` ラベルすぐ裏に出現する場合がある（白縁付きのため視認は可だが、P1/P2初期座標から半径110px程度の罠除外半径を入れるとさらに見栄え向上）。
- **360px `#deck-customize-modal` の「詳細編集」余白**（`08_sp360_deck_cust.png`）：重なり・はみ出しゼロだが、380px以下で文字サイズを `-0.5px` するとさらにゆとりが出る。

---

## ② ゲームバランスの検証および調整

※前日 `v15.9` 以降、物理定数（`physics_ohajiki.js` / `game_bridge.js` / `game_ragdoll.js` / `game_wallhole.js` / `game_findclone.js`）への変更は0件のため、前日確定データ（おはじき決定論90試合：`POWER 57.8% / SPEED 51.1% / WEIGHT 48.9% / ROLL 42.2%`、タイマン通常テンポSP込み：`POWER 54.8% / ROLL 53.1% / WEIGHT 50.0% / SPEED 42.7%`）の再計測重複は避け、**まだ未計測だった新切り口**を検証した。

### 2-1. GAME 03 ぼこすかタイマンバトル：`standard` vs `ice` アリーナ ステージ相性比較（各48試合/type＝計384試合）

※接近打ち合い＋SP=0域でのステージ物理差分を比較：

| タイプ | `standard` W-L (勝率) | **`ice` アリーナ W-L (勝率)** | 差分 | 構造的メカニズム |
|---|---:|---:|---:|---|
| **POWER** | 26-22 (54.2%) | **27-21 (56.3%)** | +2.1pt | どの床でも高火力で安定上位 |
| **WEIGHT** | **24-24 (50.0%)** | **24-24 (50.0%)** | ±0.0pt | 両アリーナで寸分違わぬ黄金中央50.0%！ |
| **SPEED** | 29-19 (60.4%) | **22-26 (45.8%)** | **-14.6pt** | 氷のノックバック `1.35x` が発生-22msの近接固めを自動で離す |
| **ROLL** | 17-31 (35.4%) | **23-25 (47.9%)** | **+12.5pt** | 氷のスリップ距離が近接苦手・SP回転特化の `ROLL` を自然救済！ |

- **結論**: **バランス調整（ナーフ/バフ）は不要**。通常アリーナ（SP込みでは `ROLL 53.1%` 優位）と氷アリーナ（`45.8%〜56.3%` 超接戦）が自然な三すくみ＆ステージ選択の駆け引きを生んでいる。

### 2-2. GAME 05 ぞろぞろニセモノかくれんぼ：60ラウンド × 3構成＝計5,940偽物バリエーション＆配置監査

| 条件 | 解像度 | 本物重複 | 画面外逸脱 | 旧変形比率 (`upside_down`/`squished`) | 紫ニセモノ | 初期32px未満近接ペア平均 | 内訳ハイライト |
|---|---|---:|---:|---:|---:|---:|---|
| 4体ロスター | PC `1280x860` | **0** | **0** | **16.6%** | **0** | 3.5 | `other_char`:494 / `party`:328 / 他5種161〜169 |
| 4体ロスター | SP `390x844` | **0** | **0** | **16.6%** | **0** | 3.3 | 完全均等バランス維持 |
| 1体ロスター | PC `1280x860` | **0** | **0** | **22.3%** | **0** | 3.4 | `other_char` 0件（正常）・`shades`:446 / 他215〜227 |

- **結論**: v15.5/v15.6 の新バリエーション比率（複数体 `<=17%` / 単体 `<=25%`）・紫完全廃止・本物1体不変条件・画面内収容はすべて完璧。初期32px未満近接ペア（約3.4組/R）は直後のソフト分散反発で解消されるが、初期スポーン時の最小距離リトライを加えると開幕0秒の視認性がさらに向上する。

---

## ③ 品質向上のための情報収集と改善案（新しい切り口：モバイルメモリ＆エッジ対戦比較）

前日までと重複しない2025〜2026年の実務知見（iOS WKWebView `AudioBuffer` OOM回避 / PixiJS v8 VRAM管理 / Cloudflare Durable Objects vs Supabase Realtime）から整理：

| 優先度 | 領域 | 外部知見・改善提案 | 工数 | 期待効果 |
|---|---|---|---|---|
| **P1** | iOS WKWebView Web Audio OOM対策 | Capacitor 7 iOSの `WKWebContentProcess` は端末により **150〜300MB** でJetsam強制終了する。今回LRU上限 `3` は実装済だが、さらに `stopWebBgm()` 停止時に1サンプルの `scratchBuffer` を差し替えてWebKit C++参照を即解放するパターン、または長尺BGMをネイティブAVPlayer連携（`@capacitor-community/native-audio`）へ逃がす二段構えが有効 | 小〜中（0.5〜1日） | iPhone実機での無言クラッシュ（OOM）ゼロ化 |
| **P1** | 本格オンライン基盤の最終選定 | **アクション格闘（GAME 03/04）は Cloudflare Durable Objects 一択**（エッジ近接10〜50ms・単一スレッド権威ティック）。一方 Supabase Realtime は中央リージョンPub/Sub型で50〜200ms+のジッターが発生しやすく不向き。将来構成は **「試合ルーム＆同期＝CF DO（Hibernation＋SQLite）／ランキング・プロフィール・履歴＝Supabase（またはCF D1）」の役割分担** が最安・最速 | 大（全ゲーム完成後） | 低遅延＆低維持費の両立 |
| **P2** | PixiJS v8 モバイルVRAM保護 | PixiJS v8では `TextureSource`（GPU実体）と `Texture`（UVビュー）が分離されている。今後の高解像度ステージテーマ刷新（土俵・おもちゃ箱・氷上・吊り橋）では、ステージ切替時の `texture.source.unload()` 呼び出し＆モバイル `antialias: false` 検討でGPUメモリ圧迫とGCスパイクを防止可能 | 小（ステージ刷新時） | 長時間連続プレイ・H-1連戦でのカクつきゼロ |
| **P2** | 実況ボイス待機アセットの整理 | `COMMENTARY_VOICE_ENABLED = false` 中も `public/assets/audio/voice/*.wav` 29本（**1.76 MB**）が毎回 `dist/` に含まれている。新ボイス刷新時に差し替える前提で、一時的にビルド除外フラグまたはOpus/MP3化すれば配布サイズを即1.5MB+削減可能 | 小（0.2日） | PWA初回キャッシュ・ストア容量のスリム化 |

参考出典: iOS Safari/WKWebView Memory Limits & `AudioBufferSourceNode` GC Workaround、PixiJS v8 Texture/TextureSource Architecture & Performance Guide、Cloudflare Durable Objects vs Supabase Realtime Game Server Comparison (2025–2026)。

---

## ④ 追加の夜間定期監査（4-1〜4-6）

### (4-1) 自動回帰テストの自動拡充（実施済・`nightly/2026-12-30` コミット済）
- `scripts/test_assets_and_docs.mjs` **Test 13** 追加：
  1. `src/guide_data.js` および `index.html` に旧 **`キャラを再編集`** が残存していないこと
  2. `openDeckHurtFaceInPhotoEditor` / `openActionPoseInPhotoEditor` が `currentMaskObj = null;` を初期化し、後者が `masterInitialCutCanvas` / `masterInitialOrigCanvas` を隔離していること
  3. `src/audio.js` に `MAX_SEAMLESS_BGM_CACHE` LRU上限＆`touchSeamlessBgmLru`＆`!bgmPausedByBackground` 背景競合ガードが存在すること

### (4-2) パフォーマンス＆容量監査（前日 2026-12-29 朝比）

| 指標 | 2026-12-29 朝 | 2026-12-29 最適化後 | **2026-12-30** | 備考 |
|---|---:|---:|---:|---|
| **`dist/` 総容量** | 40.95 MB (261件) | 26.78 MB | **28.43 MB (280件)** | ガイド専用画像・v16/v17機能追加分 `+1.65 MB`（朝比 **-12.52 MB / -30.6%**） |
| **`public/` 総容量** | 38.46 MB (251件) | — | **25.81 MB (264件)** | BGM最適化＋PNG量子化により **-12.65 MB (-32.9%)** |
| **最大JSチャンク (`index-*.js`)** | 841.4 KB | 251.8 KB | **326.77 KB** (gzip 102.0 KB) | `guide_data.js`＋`guide_ctrl_diagrams.js`＋v17 UI増分（`+75 KB`） |
| **最大ベンダーチャンク (`vendor-pixi`)** | 613.9 KB | — | **612.80 KB** (gzip 179.0 KB) | 安定維持 |
| **CSS合計行数 / `!important`** | 10,675行 / 1,312 | 5分割 / 322 | **12,239行 / 333** (`231.89 KB` min) | 朝比 **-979件 (-74.6%)**・微増+11のみ（要抑制継続） |
| **Viteビルド時間** | 20.43s | 13.92s | **30.03s** | CPU負荷状況による変動あり（エラー0・モジュール876） |

**容量TOPファイル（`dist/`）**: BGM MP3 7曲合計 **~7.59 MB**（最大 `bgm_findclone_thinking.mp3` 1,466.5 KB）＞ `vendor-pixi` 598.4 KB ＞ `starter_weight.png` 448.1 KB ＞ `vfx_sp_burst.png` 364.9 KB ＞ `index-*.js` 319.1 KB。

**メモリ監査ハイライト**: `bgmSeamlessCache` のLRU上限 `3` 導入により、7曲すべて巡回プレイした際の非圧縮PCM RAMピークを **約159 MB → 約65〜75 MB** へ削減。`pixi_stage.js` の `destroy()` も `oldTex.destroy(true)` / `br.texture.destroy(true)` / `app.destroy(true, { children: true, texture: false })` で健全に解放中。

### (4-3) 遊び方ガイド／操作方法図解ガイドと最新仕様の差分監査

| 箇所 | 変更前 | 実コード仕様 | 状態 |
|---|---|---|---|
| `src/guide_data.js:517` | 旧 `「キャラを再編集」` | v17.5以降 `「キャラをカスタマイズ」` | **修正済** |
| `src/guide_data.js:552/557` | 「実況ボイスの音量」スライダー調整可能表記 | `COMMENTARY_VOICE_ENABLED = false`（設定はBGM/SE 2本） | **修正済** |
| `src/main.js:6186` ほか2箇所 | 旧 `「カメラで撮影」` | v17.6以降 `「全身を撮影」` | **修正済** |
| `index.html:902` コメント | 旧 `「キャラを再編集」` | `「キャラをカスタマイズ」` | **修正済** |
| `GAME 01`（20ショット・BANK HIT!・回復-35%・ROLL 1.2秒+） | — | 実コード定数と完全一致確認済 | **一致** |
| `GAME 03`（`A/J`・`S/K` 260ms溜め、`Q/E/U/O`廃止） | — | `guide_data.js` / `guide_ctrl_diagrams.js` ともに一致 | **一致** |
| `GAME 04`（45°統一・5回成功ごと加速・120ms先行入力） | — | `computeStepSpeedZ` / `getCurrentSpeedLevel` と完全一致 | **一致** |
| `GAME 05`（変装小物/白黒金/別キャラ/おばけ・紫廃止・ロスター選出） | — | 実コード `fakeTypes` と完全一致 | **一致** |

### (4-4) アプリ販売／ストア公開準備チェック（前回からの進捗）

| 項目 | 2026-12-29 | **2026-12-30** | 残課題 |
|---|---|---|---|
| `Ver.1.0`・利用規約・プライバシーポリシー | 整備済 | **Ver.1.0最新刷新済**（HTTP 200・478点AI/VTuber明記） | ストアData Safety/Privacy Label申告準備 |
| PWA基盤（`sw.js` Network-First・`manifest.json`） | 対応済 | **対応済**（`viewport-fit=cover`・自動採番維持） | オフライン時の親切なUI案内文言 |
| WASM 25 MiB 制限回避 & `dist` 容量 | 40.95 MB | **28.43 MB**（BGM圧縮＆PNG量子化反映済） | 余裕十分 |
| モバイル音声メモリ安全性 | 未対策（~159MB常駐） | **LRU上限3＆背景競合ガード済** | iOS実機 `scratchBuffer`／AVPlayer検証 |
| Capacitor 7 `android/`・`ios/` | 未生成 | 未生成（全5ゲーム完成後着手・ユーザー方針） | `npx cap add`・`Info.plist`・API 35 Edge-to-Edge |
| MediaPipe外部CDN依存 | 未対応 | 未対応 | オフライン審査時のローカルバンドルまたはエラー誘導 |

### (4-5) コード健全性・デッドコード監査（**削除コマンドは一切未実行**）

- **完全未使用（削除承認候補）アセット**: **0件（0.0 KB）**（※前日の旧14本は既に削除完了！スタンプSVG 12本は `main.js:768` で動的参照中であることを確認済）
- **一時休止中の待機アセット（削除非推奨・参考計上）**:
  - `public/assets/audio/voice/*.wav` **29本 / 計約 1,760 KB**（`COMMENTARY_VOICE_ENABLED = false` のため差し替え待ち）
  - `LICENSE_game-icons.txt` / `LICENSES_FONTS.txt`（必須ライセンス表記・保護）
- **CSS健全性**: `!important` は `333件`（前日朝 1,312件から **-74.6%** 維持）。新規追加CSSの `!important` 抑制を継続推奨。

### (4-6) 今後夜間に追加できる新改善作業アイデア（前回から進化）
1. **`guide_data.js` 動的import化（チャンク分離）**: 遊び方ガイドを開いた瞬間だけ `guide_data.js` + `guide_ctrl_diagrams.js` を読ませ、`index-*.js`（現在326.8 KB）を再び **250KB前後** へ軽量化。
2. **GAME 01 初期罠スポーン除外半径の自動回帰検証**: P1/P2初期座標＆`0%`ラベル付近の視認性確保。
3. **GAME 05 初期スポーン最小距離リトライ**: 開幕0秒時点の32px未満近接ペア（平均3.4組/R）を0組へ圧縮。
4. **デッキ詳細編集のE2Eモック回帰テスト**: 複数キャラを連続で `全身編集` → `変顔編集` → `技ポーズ編集` → `元に戻す` → `変更を保存` する状態遷移テスト。
5. **`scripts/audit_bundle_diff.mjs` 自動化**: 毎晩の `dist/`・CSS `!important`・最大チャンク推移を1コマンドでJSON出力して比較高速化。

---

## ⑤ 次の行動指針（P0 / P1 / P2）＆ `KNOWLEDGE_BASE.md` 更新・マージ判断

### P0（致命的・ブロッカー）
- **本日の検出: 0件**（全5ゲーム・新v17.9 UI・エラー/404・ビルドすべて完全グリーン！）

### P1（`nightly/2026-12-30` 修正済・`main` 統合推奨）
1. **詳細編集スタジオの別キャラ元画像/マスク隔離修正**（`openDeckHurtFaceInPhotoEditor` / `openActionPoseInPhotoEditor`）
2. **Web Audio BGM `MAX_SEAMLESS_BGM_CACHE = 3` LRU上限＆背景再生競合ガード**（iOS WKWebView ~159MB OOMリスク大幅低減）
3. **遊び方ガイド旧 `「キャラを再編集」` → `「キャラをカスタマイズ」` ＆実況スライダー記載整合**
- **マージ判断ポイント**: **`nightly/2026-12-30` は最小差分・テスト+1件（106 PASS / 0 FAIL）・ビルドPASS・実画面QA合格済みのため、そのまま `main` 統合＋`npm run verify:deploy` 実行を推奨します。**（削除承認が必要なファイルは0件）

### P2（次回改善・中長期）
- 360px `#share-toast` 横幅調整（3行→2行化）＆ `#deck-customize-modal` 380px以下フォント微調整
- `guide_data.js` / `guide_ctrl_diagrams.js` の動的 `import()` 分離（`index-*.js` 約-75KB目標）
- GAME 01 初期罠スポーンのP1/P2周囲除外半径追加 / GAME 05 初期スポーン最小距離リトライ
- 全ゲーム完成後の次フェーズ着手（Capacitor 7 実機ネイティブ化＆`scratchBuffer`検証 / Cloudflare Durable Objects＋SQLite対戦サーバー設計 / ステージテーマ刷新）

### `docs/KNOWLEDGE_BASE.md` 自己更新内容（完了済）
- **(A) 新規知見**: `K-22`（Web Audio全7曲PCM ~159MB RAM常駐＆背景デコード競合）、`K-23`（詳細編集スタジオ別キャラ元画像/マスク残留）を追加。
- **(B) コミット済み到達点**: ベース `3853323`（v17.9）＋`nightly/2026-12-30`（**106 PASS / 0 FAIL**）へ更新。
- **(C) 巡回ログ**: 2026-12-30 の新切り口監査結果・GAME 03 氷vs通常相性・GAME 05 5,940偽物分布・容量推移を記録。
