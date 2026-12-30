# HUMAN TOYBOX 夜間品質保証・バランス検証・監査レポート（2026-12-31）

- **実行日時**: 2026-12-31 03:00 JST
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ningen-battle-v3.8`
- **ベースブランチ**: `main`（`f4af421` v20.10 — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2026-12-31`（**`main` へは未コミット・未プッシュ**）
- **ビルド＆自動回帰テスト結果**: `main` 113 PASS → **`nightly/2026-12-31` 全 114 PASS / 0 FAIL**（新規恒久 Test 21 追加）／ `vite build` 成功（**41.39s**, 1,921モジュール, exit code 0）
- **チャット自動整理**: `node scripts/cleanup_old_nightly_chats.mjs` 完了（アーカイブ=**1件** `740cdd95-...` / 保護・維持=**2件**）
- **前日（2026-12-30）比での検証アップデート**:
  - 前日朝 `v17.9` → 本日 **`v20.10`（20+コミット／Step 1・Step 2・SEO・オンラインホスト専権・表UI中立化・GAME 02改名完了）** へと飛躍的進化した巨大差分へ集中投下。
  - 既解決事項の重複調査を避け、**①日英バイリンガル `i18n` 全画面＆360px見切れ・未翻訳監査、②ローカル中継サーバー（`8791`）によるJAホスト×ENゲスト2端末オンライン4桁ルームE2E（ホスト専権・非停止・中止＆退出分岐）、③`GAME 05` 大型化 `124px × 23〜35体` 群衆密度シミュレーション（40シード×7構成）＆横画面 `844x390` 実機目視、④AI NSFW境界値・Cookieレス解析PII遮断・SEO（`robots.txt`/`sitemap.xml`/JSON-LD/`/en/`）監査** を新切り口として実施。
- **AGENTS.md 遵守確認**: 既存ファイル・アセットの無断削除コマンド実行なし／UI重なり0px修正・目視検証済／開始直列演出・顔モザイク焼き込み保護・初回シルエット保護・VTuber透過PNG保護・P2P同期互換・人間工学操作性をすべて維持。

---

## ① 差分重点＋全行程デバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | ベース (`main` v20.10) | 修正後 (`nightly/2026-12-31`) | 状態 |
|---|---:|---:|---|
| おはじきスマッシュ (`scripts/test_ohajiki_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| ぐらぐらバランスタワー (`scripts/test_tower_invariants.mjs`) | 9 PASS / 0 FAIL | **9 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`scripts/test_ragdoll_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| カベ穴＆ニセモノかくれんぼ (`scripts/test_wallhole_findclone_invariants.mjs`) | 10 PASS / 0 FAIL | **10 PASS / 0 FAIL** | OK |
| 静的アセット・旧名称・健全性 (`scripts/test_assets_and_docs.mjs`) | 20 PASS / 0 FAIL | **21 PASS / 0 FAIL** | **+1件拡充 (Test 21)** |
| **合計** | **113 PASS / 0 FAIL** | **114 PASS / 0 FAIL** | **Vite本番ビルド PASS (41.39s)** |

### 1-2. ヘッドレスEdge CDP実画面キャプチャ・連続操作＆2端末オンラインE2E

対象解像度: **PC `1280x860` / スマホ縦 `390x844` / 極狭スマホ `360x740` / スマホ横 `844x390`**（JA＋EN両言語）

- **JS例外 / コンソールエラー / HTTP 404**: **3ブラウザセッションすべて 0件**（`p1`, `host`, `guest` 完全クリーン！）
- **静的SEO・AIモデルエンドポイント**: `/robots.txt` (200 / 76B), `/sitemap.xml` (200 / 1,107B), `/en/` (200 / 4,337B), `/privacy.html` & `/privacy` (200 / 31,506B), `/assets/models/nsfw/model.json` (200 / 117,928B)
- **Schema.org JSON-LD**: 日英とも `@type: "VideoGame"` 有効 JSON パースOK
- **連続操作シナリオA（設定キャンセル復元）**: `BGM=50 / lang=ja` → `lang=en`＋`BGM=15`（ボタン `Save & Close` 化確認）→ `閉じる ✕` → 再オープン時に **`BGM=50 / lang=ja` へ完全復元 (`revertedOk: true`)**
- **連続操作シナリオB（2端末オンライン4桁ルーム E2E：JAホスト `1280x860` × ENゲスト `390x844`）**:
  - ルーム `8906` 作成＆合流OK／ホスト側 **初回シルエット保護デフォルトON (`hostSilhouetteDefaultOn: true`)** 確認
  - ホストが `wallhole` 選択 → ゲスト準備画面が **自動追従**・閲覧専用バナー表示・ルールボタン `disabled=true`・開始ボタン **`READY!`** へ切替確認
  - ゲスト `READY!` 押下 → ホスト側 **`相手（2P）が準備OK!!`** 反映、ゲスト側 **`READY!! (Cancel)`** 切替確認
  - 両者バトル突入 → ゲスト設定画面が **`Leave Online Room`**（非停止継続）に分岐確認
  - ホスト「試合を中止する」実行 → **両者とも `screen-game-prep` へ同期復帰**
  - 再突入後ゲスト「ルームから退出」実行 → **ホストは `screen-online`（ルーム `8906` 保持）へ、ゲストは `screen-lobby` へクリーン復帰**
- **EN 360px 準備画面全6種目 / ガイド12カテゴリ**: 全6種目 `overflowX: 0`, `badBtns: []`／ガイド全12カテゴリ4辺均一 `#1c103b` 黒枠・1行収容・欠落英語タイトル `0 / 44`

### 1-3. 今回発見・修正した全バグ＆不整合（すべて `nightly/2026-12-31` コミット＆再目視検証済）

| 優先度 | 種別 | 箇所 | 発見内容（1次根拠） | 修正内容・再検証結果 |
|---|---|---|---|---|
| **P1** | コールドスタート戦闘起動クラッシュ | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L8324-L8334) | プリセット初期生成完了前にバトル開始が走ると `launchSingleStage` が `undefined` を渡し `OhajikiGame.createBody` で `TypeError: Cannot read properties of undefined (reading 'stats')` 例外。待機室 `#toybox-p1-img` も未読込時に壊れ画像アイコン表示 | `startModeOrGP()` 冒頭に `!preP1 \|\| !preP2` 安全ガード（案内トースト＋return）追加、`#toybox-p1-img` 未読込時は1×1透過SVG化（Test 21・実機例外0件確認） |
| **P1** | UI重なり（Rule 8違反） | [src/styles/04_games_hud_controls.css](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/styles/04_games_hud_controls.css#L1558-L1576) | `GAME 05` スマホ横画面 `844x390` で、`03_battle_fullbleed_ui.css` の `!important` に横画面縮小CSSが上書き負けし、巨大スタンプドックが**金枠の右下角に重なっていた** | 横画面スタンプをコンパクト **`2×2` グリッド（`97×95`）** へ刷新。高解像度目視QA（`fixed_13_ja_land_findclone_r1.png`）で金枠と完全分離＆右親指操作最適化を確認！ |
| **P1** | UI重なり（Rule 8違反） | [src/styles/03_battle_fullbleed_ui.css](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/styles/03_battle_fullbleed_ui.css#L676-L682) | `#screen-online`（`360px` EN）で `.online-single-wrap.has-ctx-help > h3` に `?` 回避用 `padding-right` が無く、**`?` ボタンが見出し末尾 `invite!` に被っていた** | PC `42px` / スマホ `36px` の `padding-right` を追加。再目視QA（`fixed_04_en_sp360_online.png`）で非干渉2行収容を確認！ |
| **P1** | EN見切れ・文字欠け | [src/i18n.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/i18n.js#L250), [src/styles/05_cutout_deck_latest.css](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/styles/05_cutout_deck_latest.css#L1526-L1538), [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L5260) | `#deck-customize-modal`（`360px` EN）の技ポーズ6行で **`Edit Studio` → `dit Studi`**, **`Uppercut` → `Uppercu`** と見切れ、タイトル `「〇〇」をカスタマイズ` も日本語のままだった | `'詳細編集': 'Edit'` へ簡潔統一＋英語時バッジ列 `54px→64px`＆文字 `0.62rem`＋タイトル `t(...)` 化。実機再計測 **`clipped: []`** ＆再目視QA（`fixed_08_en_loaded_deck_cust.png`）で完璧確認！ |
| **P1** | EN未翻訳・全角句読点＆旧表記中立化 | [src/i18n.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/i18n.js#L681), [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L1519-L2000), [src/result_card.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/result_card.js#L212-L270) | ①`i18n.js` 判定正規表現が全角句読点 `）。` を除外していた＋`ご利用にあたって：` 後スペース欠落。②待機室ラベル・設定保存トースト・`#deck-replace-modal` 全文・`onRemoteFighter` 通知（旧 `セーフモードにより` 表記も残存）・`result_card.js` 括弧/既定名が未英訳 | 正規表現へ `\u3000-\u303f\uff00-\uffef` 追加、該当動的文言を `t(...)` 化＆ `初回シルエット保護により？表示中` へ中立化。再目視で `Online Notice: ... (Terms & Image Guidelines).` 完全確認！ |
| **P2** | 不要ローカルタイマー抑制 | [src/analytics.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/analytics.js#L63-L290) | `localhost` / `file://` で外部スクリプト抑止中も `umamiWebsiteId` が真のため、イベント発火ごとに12秒間の `setInterval` 待機フラッシュが動いていた | `externalScriptsAllowed` フラグで外部抑止時はキュー待機タイマーを起動しないよう最適化（Test 21検証） |

#### 未修正・観察メモ（任意P2）
- **準備画面の残存動的EN文字列**（`14_en_sp390_online_guest_prep.png` 実測）: `prep-vs-header-title`（`出場するキャラをデッキからえらぶ`）、`bridge-roster-status`（`4 / 5体 選択中`）、`btn-toggle-hurt-preview`（`変顔を見る`）および既定名 `プレイヤー1` 等が動的代入時に未 `t(...)`（プリセット名は固有名詞のため現状維持可）。次回のEN磨き込みで一括対応推奨。
- **設定モーダルPC `1280x860` の下端わずかなスクロール**: `Save & Close` / `Reset Defaults` が初期表示で約20pxだけ下に隠れる（機能は正常。`settings-footer-btns` の `sticky bottom: 0` またはパディング微圧縮で1画面収容可能）。
- **GAME 04 初期読込中のスタンプ位置実機再確認**: 今回の検証ではSwiftShader環境での初回プリセットAI生成待ちで `g4` がガード動作して準備画面に留まったため、`fixed_09` 単体の再撮影のみ次回実行時にロングタイムアウトで追確認推奨（なお `src/main.js:8435` のインラインクリアコード維持とテスト全件はPASS確認済）。

---

## ② ゲームバランスの検証および調整

※前日 `v15.9` 以降、`GAME 01〜03` の物理定数変更は0件のため既計測データ（おはじき決定論90試合 `POWER 57.8% / SPEED 51.1% / WEIGHT 48.9% / ROLL 42.2%`、タイマン通常テンポSP込み `POWER 54.8% / ROLL 53.1% / WEIGHT 50.0% / SPEED 42.7%`・氷 `45.8%〜56.3%`）の再計測重複を省き、**v17.12〜14 で変更された `GAME 05` 大型化×増員群衆** と **v18.0〜v19.1 NSFW境界値 / 解析PII遮断** を新規シミュレーション検証した。

### 2-1. GAME 05 ぞろぞろニセモノかくれんぼ：`124px`×`23→35体` 密度＆被りシミュレーション（各40シード）

| 条件 | `worldW×H` | 総体数 | 占有面積比 | 開幕 `<50px` 組 | 開幕 `<74px` 組 | 3秒後 `<74px` 組 | **3秒後に本物へ62px未満近接率** |
|---|---:|---:|---:|---:|---:|---:|---:|
| PC `1280x860` R1 | 1120×660 | 23体 | 0.39 | 0.00 | 0.10 | 7.60 | 17.5% |
| PC `1280x860` R5 | 1120×660 | **35体** | **0.59** | 0.00 | 1.48 | **19.95** | **67.5%** |
| スマホ縦 `390x844` R1 | 720×1140 | 23体 | 0.33 | 0.00 | 0.00 | 6.78 | 12.5% |
| スマホ縦 `390x844` R5 | 720×1140 | 35体 | 0.50 | 0.03 | 0.35 | 17.35 | 37.5% |
| スマホ横 `844x390` R1 | 920×660 | 23体 | 0.49 | 0.00 | 0.28 | 9.68 | 17.5% |
| スマホ横 `844x390` R5 | 920×660 | **35体** | **0.74** | 0.00 | 4.60 | **24.07** | 45.0% |
| 極狭縦 `360x740` R5 | 720×1080 | 35体 | 0.54 | 0.00 | 0.88 | 19.23 | 37.5% |

- **評価**:
  - R1（23体）はPC・スマホ縦・横すべて **見やすさ・表情判別性とも最高レベル**（実機スクショ `11_ja_sp390_findclone_r1.png` / `12_ja_pc_findclone_r1.png` でも抜群の視認性を確認！）。
  - R5（35体）は「ゲーム後半のカオスな盛り上がり」として成立しつつ、**横画面 `844x390`（面積比 0.74）とPC R5（3秒後本物近接率 67.5%）がやや密**。本物はタップ優先半径 `74px` を持つため詰みは起きないが、視覚上の隠れ過ぎを減らしたい場合は **「本物の描画Zオーダーを常に手前または半数以上前側寄りに制御」or「`sepDist` `66→74`（横長のみ上限30体）」** を任意P2調整候補として提案します。

### 2-2. NSFW ガード境界値 & 解析PIIサニタイザ検証
- 通常画像: `Sexy=0.96` → **safe** / `Porn=0.72` → **blocked** / `Hentai=0.80` → **blocked** ✅
- VTuber透過PNG: `Hentai=0.80` → **safe** / `Hentai=0.88` → **blocked** / `Porn=0.72` → **blocked** / `Porn+Hentai=0.89` → **safe** / `0.90` → **blocked** ✅
- Cookieレス解析PII遮断: `room`, `playerName`, `image`（DataURL）が **100%物理除去**、`count: 99999 → 9999` クランプ、`ref_host` サニタイズOK ✅

---

## ③ 品質向上のための情報収集と改善案（新切り口：多言語SEO・福笑い478点＋Blendshapes・ショート動画流入設計）

| 優先度 | 領域 | 外部知見・実践改善案（2025–2026標準） | 工数 | 期待効果 |
|---|---|---|---|---|
| **P1** | 多言語SPA SEO（`/en/`） | Googleは `meta http-equiv="refresh" content="0;..."`＋自己 `canonical: /en/` の組み合わせをソフトリダイレクト扱いし、英語ページが検索インデックスから脱落しやすい。Viteマルチページビルド（または静的英語HTML生成）で **`/en/` をリダイレクト無しで直接描画** し、`sitemap.xml` と相互 `hreflang` を一致させるのが最善 | 小〜中（0.5日） | 英語検索「cutout photo party game」等の自然流入獲得 |
| **P1** | 大型アプデ第1弾「顔面福笑い」技術設計 | MediaPipe `FaceLandmarker` の **478点輪郭ループ＋`ctx.clip()`＋`blur(2px)`フェザー** を使えば、重いピクセルマスク無しで目・眉・鼻・口を60fps瞬時切り抜き可能。さらに **52種の ARKit `blendshapes`**（`jawOpen` / `eyeBlinkLeft` / `mouthSmileLeft`）を用いれば「変顔度ボーナス」「口あんぐりボーナス」等の爆笑自動採点がサーバー0円で実現できる | 中（新種目実装時） | 新種目「顔面福笑い」の爆笑度＆実装速度を最大化 |
| **P2** | ショート動画→Web→Steam転換導線 | 2025–2026年のインディ事例分析では、ショート動画再生数の上位10%が全体の70〜80%を牽引し、**動画冒頭2秒の予測不能ハプニング＋末尾の明確な検索/URL CTA＋ランディング画面サムネとの視覚一貫性** が転換率を決める。今後Step 2→3ではゲーム内決着後や「なにするゲーム？？」に将来Steamウィッシュリスト枠を用意できる余白設計が有効 | 小（企画設計） | SNS認知の取りこぼしゼロ化＆将来の有料版初速向上 |

---

## ④ 追加の夜間定期監査（4-1〜4-6）

### (4-1) 自動回帰テストの自動拡充（完了・`nightly/2026-12-31` コミット済）
- `scripts/test_assets_and_docs.mjs` **Test 21** 追加：
  1. `.online-single-wrap.has-ctx-help > h3` の `?` 非干渉パディング維持
  2. `startModeOrGP()` 冒頭のコールドスタート `!preP1 \|\| !preP2` 安全防御維持
  3. 待機室・設定保存・`#deck-replace-modal` の `t(...)` 化と旧 `セーフモードにより` 再混入防止
  4. `src/i18n.js` の全角句読点 `\u3000-\u303f` 検出対応・`詳細編集: 'Edit'` 短縮
  5. `src/analytics.js` `externalScriptsAllowed` による localhost 不要12秒タイマー抑止
  6. `GAME 05` 横画面スタンプ `2×2` グリッド & EN技ポーズ行 `64px` 拡張維持

### (4-2) パフォーマンス＆容量監査（前日 2026-12-30 朝比）

| 指標 | 2026-12-30 朝 | **2026-12-31** | 差分・備考 |
|---|---:|---:|---|
| **`dist/` 総容量** | 28.43 MB (280件) | **32.93 MB (289件)** | `+4.50 MB`（NSFW純バイナリ重み `2.62 MB`＋`vendor-nsfw` `1.60 MB`＋`ogp_en.jpg` `269 KB`） |
| **`public/` 総容量** | 25.81 MB (264件) | **28.70 MB (270件)** | NSFW重み・英語OGP追加分 |
| **初期JS (`index-*.js`)** | 326.77 KB (gzip 102.0 KB) | **312.69 KB (gzip 96.93 KB)** | **-14.08 KB 軽量化維持！**（ガイド・NSFW・PeerJSすべて分離済） |
| **動的チャンク (`vendor-nsfw`)** | — | **1,599.56 KB (gzip 269.72 KB)** | 初回ロード影響 **0 KB / 0 ms**（キャラ作成・登録時のみ遅延ロード） |
| **CSS行数 / `!important`** | 12,239行 / 333件 | **12,500行 / 331件** | `!important` **-2件**（前々日朝 1,312件比 **-74.8%** 維持！） |
| **Viteビルド時間** | 30.03s | **41.39s** | 1,921モジュール（TF.jsサブパッケージ分・初回 `1m17s` → 安定時 `41.4s`） |

### (4-3) 遊び方ガイド／操作方法図解ガイドと最新仕様の差分監査
- `src/guide_data.js` 旧用語（`同端末`/`スマホ1台`/`4コマ`/`配信セーフ`/`タワーバトル`/`キャラを再編集`/`準備中`）: **0件** ✅
- `GUIDE_EN_TITLES` 欠落: **`0 / 44`**（全12大カテゴリ＆全32小項目100%英訳一致）✅
- `index.html` `meta`/`OGP`/`JSON-LD`/`robots.txt`/`sitemap.xml`: すべて最新「ぐらぐらバランスタワー」「オンライン4桁ルーム」「Solo CPU」へ完全整合 ✅

### (4-4) アプリ販売／ストア公開準備チェック（前回からの進捗）

| 項目 | 2026-12-30 | **2026-12-31** | 残課題 |
|---|---|---|---|
| NSFW対策・初回シルエット保護 | 未着手 | **完了！（v18.0＋VTuber透過PNG最適化）** | 実ユーザー投稿時の閾値フィードバック観察 |
| 日英2言語対応・英語OGP | 未着手 | **完了！（v19.0–19.1＋今夜EN見切れ修正）** | 動的EN文字列残り数箇所＋`/en/` 非リダイレクトHTML化 |
| 本格オンライン4桁ルーム | 未着手 | **本番稼働完了！（CF Workers+DO / ホスト専権 / E2E合格）** | 複数人勝ち抜き乱入・レート戦は将来検討 |
| Cookieレス解析・規約配信ガイドライン | 未着手 | **本番稼働完了！（CF＋Umami 2層 / 日英規約）** | 公開後の離脱率・人気種目データ分析 |
| Google検索インデックス基盤 | 未着手 | **完了！（`robots`/`sitemap`/JSON-LD/Search Console）** | Search Console 登録後1〜2週間のインデックス追跡 |
| Capacitor 7 `android/`・`ios/` | 未生成 | 未生成（全ゲーム完成後・ユーザー方針） | `npx cap add`・`Info.plist`・iOS `scratchBuffer` 検証 |

### (4-5) コード健全性・デッドコード監査（**削除コマンドは一切未実行**）
- **完全未使用の画像・音声アセット**: **0件**（`assets/icons/stamps/*.svg` 12本は `main.js:768` 動的参照確認済、待機ボイス `voice/*.wav` 29本は差し替え待ち保護）
- **【ユーザー承認待ち】旧「爆笑4コマ」残存デッドコード棚卸し**:
  - `src/styles/02_responsive_polish.css:1261-1288`（`.fourkoma-modal-card` / `.fourkoma-preview-wrap` / `.fourkoma-preview-img` / `.fourkoma-action-row` — HTML撤去済みで完全未使用）
  - `src/main.js` 内の `FourKomaRecorder` 関連参照（`lines 102, 112-114, 1747-1748, 2039, 8117-8119, 8383-8384, 8398, 8600-8602, 8950-8988`）※`downloadCanvasPng` / `shareCanvasImageNative` は他機能で使用中のため `src/highlight_4koma.js` ファイル自体は残置 or ユーティリティ分離を推奨
- **`src/main.js:1906-1919`**: `ONLINE_COMING_SOON` フォールバック分岐（常時 `false`、文言は今回 `t(...)` 化済）

### (4-6) 今後夜間に実行できる新改善アイデア（前回から進化）
1. **残存動的EN文字列の完全網羅監査スクリプト**: `nightly_qa.mjs` の `AUDIT_VISIBLE_JP_FN` を恒久テスト補助化して、準備画面・デッキ・トーストの英語漏れを自動ゼロ維持。
2. **`GAME 04` ロングタイムアウト実機QA（スタンプ＋横画面＋右クリック非誤爆）**: プリセットAI生成完了待ちを組み込んだ決定論キャプチャ。
3. **`/en/` 静的マルチページ生成のプロトタイプ検証**: `meta refresh` 廃止でSEO満点化するVite設定案の作成。
4. **「顔面福笑い」向け `FaceLandmarker` 478点パーツ切り抜きベンチマーク**: 既存 `cutout.js` の3段AIパイプラインを流用し、目・眉・鼻・口の自動抽出精度＆処理時間を事前計測。
5. **旧 `fourkoma` デッドコード安全分離PR（承認後）**: `downloadCanvasPng`/`shareCanvasImageNative` を残したまま不要録画クラス＆CSSをクリーン除去。

---

## ⑤ 次の行動指針（P0 / P1 / P2）＆ `KNOWLEDGE_BASE.md` 更新・マージ判断

### P0（致命的・ブロッカー）
- **未解決P0: 0件**（全3ブラウザセッション例外0・404ゼロ・全114テスト＆ビルド完全グリーン！）

### P1（`nightly/2026-12-31` 修正済・`main` 統合推奨）
1. コールドスタート戦闘起動クラッシュ防御＋待機室未読込壊れ画像アイコン解消（`src/main.js`）
2. `GAME 05` スマホ横画面 `844x390` スタンプの金枠被り解消（`2×2` コンパクト化・目視OK）
3. `#screen-online` `360px` EN 見出し `?` 重なり解消（`padding-right` 追加・目視OK）
4. `#deck-customize-modal` EN `360px` 技ポーズ6行の見切れ＆タイトル英訳修正（`clipped: []`・目視OK）
5. `i18n.js` 全角句読点 `）。` 検出漏れ修正＆動的 `t(...)` 補強＋旧 `セーフモードにより` 中立化＋`result_card.js` 英語括弧修正
6. `src/analytics.js` `localhost` 不要12秒待機タイマー抑止＋**Test 21** 恒久追加

### P2（次回任意改善・中長期）
- `public/en/index.html` の `meta refresh` 廃止 → リダイレクト無し静的英語エントリHTML化（SEO強化）
- 準備画面・デッキ詳細の残り動的EN文字列（`prep-vs-header-title` / `bridge-roster-status` / `変顔を見る` 等）の完全英語化
- `GAME 05` R5（35体）横画面/PC時の密度調整検討（本物手前描画優先または横画面上限微調整）
- PC設定モーダル `1280x860` のフッターボタン（`Save & Close`）初期表示収容微調整
- 旧 `fourkoma` デッドコード（CSS 4クラス＋`main.js` 参照）のクリーン除去（※承認後）
- 大型アプデ第1弾「顔面福笑い」の `FaceLandmarker` 478点＋ARKit Blendshapes 技術検証

### `docs/KNOWLEDGE_BASE.md` 自己更新内容（完了済）
- **(A) 新規知見**: `K-26`（i18n全角句読点正規表現漏れ・`has-ctx-help > h3`余白漏れ・横画面スタンプ`!important`競合）、`K-27`（コールドスタート`startModeOrGP`ガード・`/en/` `meta refresh` SEOリスク）を追記。
- **(B) 到達点更新**: **114 PASS / 0 FAIL**・2026-12-31 夜間4回目ログを追記。
- **(C) ビジョン/方針**: 既存記載（Step 1〜2完了・顔面福笑い・表UI中立化・3層論理思考）と矛盾ゼロを維持。
