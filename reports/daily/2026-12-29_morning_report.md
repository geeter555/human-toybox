# HUMAN TOYBOX 夜間品質保証・バランス検証・監査レポート（2026-12-29）

- **実行日時**: 2026-12-29 03:00 JST
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ningen-battle-v3.8`
- **ベースブランチ**: `main`（`db61151` — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2026-12-29`（**`main` へは未コミット・未プッシュ**）
- **ビルド＆自動回帰テスト結果**: `main` 92 PASS → **`nightly/2026-12-29` 全 94 PASS / 0 FAIL**（初回92件＋新規恒久テスト+2件）／ `vite build` 成功（**20.43s**, exit code 0）
- **前日比での検証アップデート**:
  - 既解決事項（`viewport-fit=cover`, `lottie_light.js`, `manualChunks`, `sw.js`, `ort-wasm` 22.8 MB分離等）の重複調査を省き、**v14.5〜v15.0 で新設された「顔だけ変顔合成」「ドキドキしょうがいパニック（45°統一・完全ランダム3連・PC案A/スマホ案B）」「タワーバトル高層カメラ」「操作図解ガイド3タブ」「狭幅320px＆横画面844px」**を集中監査。
  - 新たに **P0 致命的クラッシュ1件＋配信セーフ保護漏れ1件・P1 実画面UI重なり/CSS詳細度/誤爆操作/旧仕様文言4件・P2 狭幅遷移バナー1件** を1次根拠＋高解像度目視QAで発掘・修正し、再ビルド＆3解像度実画面アフター検証まで完結。
- **AGENTS.md 遵守確認**: 既存ファイル・アセットの無断削除コマンド実行なし／UI重なり0px修正＆目視確認／開始直列演出・顔モザイク焼き込み保護・配信セーフモード・VTuber透過PNG保護・P2P同期互換・人間工学操作性をすべて維持。

---

## ① 差分重点＋全行程デバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | ベース (`main`) | 修正後 (`nightly/2026-12-29`) | 状態 |
|---|---:|---:|---|
| おはじきスマッシュ (`scripts/test_ohajiki_invariants.mjs`) | 33 PASS / 0 FAIL | **33 PASS / 0 FAIL** | OK |
| ぐらぐらタワーバトル (`scripts/test_tower_invariants.mjs`) | 9 PASS / 0 FAIL | **9 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`scripts/test_ragdoll_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| カベ穴＆ニセモノさがし (`scripts/test_wallhole_findclone_invariants.mjs`) | 6 PASS / 0 FAIL | **7 PASS / 0 FAIL** | **+1件拡充** |
| 静的アセット・旧名称・健全性 (`scripts/test_assets_and_docs.mjs`) | 7 PASS / 0 FAIL | **8 PASS / 0 FAIL** | **+1件拡充** |
| **合計** | **92 PASS / 0 FAIL** | **94 PASS / 0 FAIL** | **Vite本番ビルド PASS (20.43s)** |

### 1-2. ヘッドレスEdge実画面キャプチャ＆DOM数値監査

対象解像度: **PC `1280x860` / スマホ縦 `390x844` / 狭幅スマホ `320x640` / スマホ横 `844x390`**

- **JS例外 (`pageErrors`)**: **0件**
- **ローカル404 / HTTPエラー**: **0件**
- **コンソールエラー**: **0件**
- **タイトル黄色点線リング**: DOM検査 `[]`（完全削除済を目視確認）
- **変顔登録UI（`pc_cutout.png`）**: `＋変顔(顔のみ)`・`未登録（自動）` の2列構成・重なりゼロを目視確認
- **準備画面（`pc_prep_wallhole.png`）**: デッキ1行横スクロール・ルールボタン `<small>` 無し・`ドキドキしょうがいパニック` タイトル正常表示を確認（※旧 `30°回転` 表記残存を検出＆修正済）
- **GAME 04 開始演出直列化**: `final_pc_1280.png` で `GO!!` 単体表示（重複ゼロ）を目視確認

#### 今回発見・修正した全バグ＆不整合一覧（すべて `nightly/2026-12-29` コミット済）

| 優先度 | 種別 | 箇所 | 発見内容（1次根拠） | 修正内容・検証結果 |
|---|---|---|---|---|
| **P0** | 致命的クラッシュ | [src/cutout.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/cutout.js#L670-L756) | `extractHurtFaceFromFile` が未定義関数 **`loadImageFromFile(file)`** を呼んでおり、`try/catch` に飲み込まれて変顔（顔だけ登録）が **100% ReferenceError 失敗**していた | `loadImageFromFile(file)` を `URL.createObjectURL` ＋ `decodeImageFromUrl` ＋ `finally` の `revokeObjectURL` で安全実装（回帰テスト追加） |
| **P0/P1** | 顔モザイク保護漏れ | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L3695-L3721), [src/cutout.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/cutout.js#L1777-L1799) | 顔モザイク焼き込み済みキャラに後からデッキ詳細で「変顔を変更」すると、モザイク設定（`censorMeta`）未保存のため**生変顔がそのまま合成され顔隠しが解除される**配信事故リスクがあった | `saveCutoutFighterToDeck` で `censorMeta` を保存・`deserializeFighter` で維持し、`deck-hurt-face-input` 時は `bakeFaceCensorToNewCanvas` で自動再焼き込み（回帰テスト追加） |
| **P1** | 実画面UI重なり | [src/game_wallhole.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/game_wallhole.js#L2629-L2688) | 高解像度目視QAで `sp320_battle_wallhole_left.png` と `sp_land_battle_wallhole.png` にてキャラ頭上の `プレイヤー1` と `CPU` が **「プレイヤー1:PU」「プレイヤー1U」に崩壊**しているのを発見 | `computeFighterLabelLayout()` を追加。三角マーカーは頭上維持しつつ名前テキストを左右自動シフト＋極近接時Y段差分離＋画面端クランプ。**320px / 844x390 / 1280x860 全てで重なり0pxを目視確認** |
| **P1** | CSS詳細度負け誤表示 | [src/style.css](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/style.css#L8485-L8585) | `.wh-btn-hand { display: none; }` が後続の `.wh-3d-btn { display: inline-flex; }` に同詳細度で上書きされ、**PC `1280px` と横画面 `844x390` でも `⇄` ボタンが誤表示**されていた | ベース・`@media (max-width: 820px)` 両方を `.wh-3d-btn.wh-btn-hand` へ統一。実機計測で **PC 1280=`none` / 横844=`none` / 縦320=`flex`** を確認＆目視検証済 |
| **P1** | PC操作誤爆バグ | [src/game_wallhole.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/game_wallhole.js#L1083-L1092) | `onDown` のマウス分岐に `e.button !== 0` ガードがなく、PC右クリック45°回転時に `mousedown(button=2)` → `mouseup(button=2)` がクリーンタップと判定されジャンプが誤爆し得た | `if (e.button !== undefined && e.button !== 0) return;` を追加（回帰テスト追加） |
| **P1** | 旧仕様文言残存（2箇所） | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L370-L403), [index.html](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/index.html#L1736-L1749) | ①`GAME_INFO.wallhole` に旧 **`30°回転`（5箇所）／`斜め脳カベ`／`▲ジャンプ`** 残存、②`index.html` おはじき徹底ガイドに旧 **`12ショット経過`** 残存（実コード `SUDDEN_DEATH_TURNS = 20`） | ①45°回転・床貫通斜めゲート・画面タップジャンプへ全更新、②「20ショット（各自10手）経過（残5警告）」＆SPEED貫通閾値（44/38/34%）へ整合（回帰テスト追加） |

#### 軽微・次回対応候補（未修正／目視QA発見）
- **【P2】狭幅 `320x640` 開始演出バナー**: `after_sp320_wallhole.png` にて、`ドキドキしょうがいパニック` バナー枠が左右端へ触れ、`プレイヤー1` が **`プ…`** / `CPU` が **`C…`** に省略表示される（390px以上では問題なし）。`360px` 以下向けフォント縮小・縦積み調整を推奨。
- **【P2】タイトル初期ロゴアニメ待機**: 初回ロード直後 2秒未満で `TOYBOX` ロゴが順次表示される（エラーなし、`sp320_guide_key.png` 背景等では完全表示）。
- **【補足】QAスクリプトの誤検知メモ**: `pc_prep_wallhole` の `overlaps: 3` および設定→退出確認時の `btn-confirm-quit-no` 重なりは、DOM階層・`z-index` 上前面の正当なモーダル重なりまたは疑似装飾要素によるもの（視覚破綻なし）。また今回はトランジション待機調整のため、デッキ画面10体超スクロール＆ガイド3タブ全幅の目視確認は次期バックログへ引き継ぎ。

---

## ② ゲームバランスの検証および調整

### 2-1. GAME 04（ドキドキしょうがいパニック）v15.0 全3コース × 500ウェーブ連続耐久

速度レベルを `0 → 19` まで段階引き上げながら、各コース500ウェーブ連続生成（計 **1,500ウェーブ**）を実コード検証：

| コース | `wall → wall` 禁止違反 | 極短間隔 (`<32f`) | 狭穴 (`<100px`) | 非45°角度違反 | `NaN` | 主な生成構成 |
|---|---:|---:|---:|---:|---:|---|
| **`mix`（完全ランダム）** | **0** | **0** | **0** | **0** | **0** | `wall_action_combo`(430), `corner_gap`(18), `tall_slot`(12), 他5種均等（上位: `wall→shark`(82), `wall→hurdle`(74), `wall→hurdle→hurdle`(50), `wall→shark→shark`(41)） |
| **`silhouette`** | **0** | **0** | **0** | **0** | **0** | `photo_silhouette`(500) |
| **`action`** | **0** | **0** | **0** | **0** | **0** | `triple_hurdle`(143), `shark_hurdle_combo`(133), `shark_fin`(86), `low_bar`(73), `double_hurdle`(65) |

- **結論**: v15.0 完全ランダム連結生成器は **破綻ゼロ・クリア不可パターンゼロ** で極めて堅牢。

### 2-2. GAME 02（ぐらぐらタワーバトル）v15.0 高層15体カメラ安定性

- `mini` サイズ15体着地シミュレーション（`overviewZoom = true`, `overviewZoomBlend = 1`）:
  - `bodies=1`: `topY=485.0`, `scale=0.932`, `originY=34.4`, `camY=0.0`
  - `bodies=8`: `topY=177.0`, `scale=0.762`, `originY=144.4`, `camY=-4.5`
  - `bodies=15`: `topY=-131.0`, `scale=0.528`, `originY=296.0`, `camY=-8.1`
- **`badCam = 0` / 最大1体あたりスケール変動 `0.042`**：超高層でも滑らか・ブレ＆NaNゼロ。

### 2-3. GAME 03（ぼこすかタイマンバトル）v15.0 4タイプ総当たり（N=96/type, `standard`）

※最新 `main` には `WEIGHT` 強化（`118HP / 28HP / 4.6s`）、`ROLL` パッシブ `1.28x`、`SPEED` SP 8連打が既に反映済み。

| タイプ | W-L-D (96試合) | 勝率（全試合） | 勝率（決着のみ） | 前日比（決着のみ） | 平均与ダメ | 備考 |
|---|---:|---:|---:|---:|---:|---|
| **SPEED** | 47-32-17 | **49.0%** | **59.5%** | 46.8% → 59.5% | 19.1 | 発生-22msが固定間隔の近接打ち合いで刺さる |
| **WEIGHT** | 37-33-26 | 38.5% | **52.9%** | **38.8% → 52.9%** | 13.7 | **118HP強化で最弱帯から黄金中央へ完全復帰！** |
| **POWER** | 41-37-18 | 42.7% | **52.6%** | 55.9% → 52.6% | 13.7 | 安定中央帯 |
| **ROLL** | 30-53-13 | 31.3% | **36.1%** | 58.9% → 36.1% | 11.4 | ※今回AIがSP到達前に時間切れ（`SP/rnd=0.00`） |

- **重要な一次知見**: 今回は固定12F間隔AIで牽制・空振りが多く30秒間にSPが貯まらない条件となったが、**「SPが発動しない膠着戦では、SP回転パッシブ特化の `ROLL` が最弱（36.1%）、発生-22msの `SPEED` が最強（59.5%）になる」**という構造的トレードオフが定量化された。
- **今回は過度な調整を見送り**（SP 0回ドメインだけで `ROLL` をアッパーするとSP 1〜2回発動域で暴走するため）、次回は `updateCpuAI` 準拠の積極接近AIで **SP込みの通常テンポ勝率** を再計測したうえで調整判断することを推奨。
- ※GAME 01 の `Image` モック＋反射/穴狙いスマートAI統合検証は今回エラー（モック不足）でスキップのため、次回バックログへ継続。

---

## ③ 品質向上のための情報収集と改善案（新しい切り口：ストア審査・DO Hibernation実運用・Juice）

前回と重複しない2025〜2026年の実務知見（Capacitor 7 ストア審査要件 / Cloudflare Durable Objects WebSocket Hibernation + SQLite / パーティ格ゲーのJuice＆入力バッファ）から整理：

| 優先度 | 領域 | 改善案・外部知見 | 工数 | 期待効果 |
|---|---|---|---|---|
| **P1** | Capacitor 7 ストア審査対策 | ①Android API 35+ Edge-to-Edge 強制への実機確認 ②iOS `Info.plist` 許可文言の具体記載（`NSCameraUsageDescription` / 写真ライブラリ） ③**`webglcontextlost` / `webglcontextrestored` リスナー** ④iOSマナーモード尊重＆電話着信中断時の `AudioContext` 自動ポーズ／復帰 | 中（1〜2日） | App Store / Google Play 審査リジェクト防止、バックグラウンド復帰後の真っ黒画面ゼロ化 |
| **P1** | BGM容量の抜本軽量化 | `dist` 全体の **43%（17.6 MB）** が BGM MP3 7曲。96〜112kbps または Opus（フォールバック付）へ最適化すれば初回／PWA更新通信を約 **8〜10 MB削減** 可能 | 小（0.5日） | スマホ回線ロード大幅高速化・アプリ配布サイズ縮小 |
| **P1** | DO Hibernation設計落とし穴対策 | 将来のオンライン対戦を Cloudflare Workers + Durable Objects（WebSocket Hibernation API）で組む際は、**ハイバネーション時にクラス内メモリ変数が消えるため、ルーム状態・再接続セッショントークンは必ず DO 内蔵 SQLite（`this.sql`）へ即永続化**する。また高頻度60fpsティック（`setAlarm()`連発）は休止を妨げるため、ターン制／低頻度スナップショットはHibernation、アクション中のみ短時間アクティブ化するハイブリッド設計が最安・最速 | 大（段階実装） | 月額待機コスト極小化＆モバイル電波瞬断からのシームレス再接続 |
| **P2** | 手触り・Juice（パーティ格ゲー知見） | ①GAME 04 で着地直前ジャンプの **先行入力バッファ（100〜140ms）** を入れると3連ハードル＆複合コンボの「押したのに出ない」不満が激減する ②「勝敗カード→ワンボタン即再戦」への動線短縮（リビングでのテンポ向上） ③GAME 01〜03 含め、被弾時のピッチ変動・短時間ヒットストップ階層化（弱/強/SP） | 小〜中（0.5〜1日） | 商業インディパーティゲーム水準の気持ちよい手触り獲得 |
| **P2** | CSS負債の計画的スリム化 | `src/style.css` が 10,675行 / `!important` 1,312箇所と拡大中。今回の `.wh-btn-hand` のように詳細度バグが起きやすいため、ゲーム別CSS分割＋`@layer`（reset/base/components/utilities）導入を段階計画化 | 中（1〜2日） | 詳細度事故・意図しないUI上書きの根本防止 |

参考出典: Capacitor 7 公式アップグレード＆API 35要件、Cloudflare Durable Objects WebSocket Hibernation & SQLite 公式ドキュメント、インディ格ゲー／パーティゲーム Game Feel 設計ガイド（Input Buffering / Coyote Time / Hitstop）。

---

## ④ 追加の夜間定期監査（4-1〜4-6）

### (4-1) 自動回帰テストの自動拡充（実施済・`nightly/2026-12-29` コミット済）
1. `scripts/test_wallhole_findclone_invariants.mjs` **Test 7** 追加:
   - PC右クリック（`button=2`）の `mousedown` → `mouseup` でジャンプが誤爆しないこと
   - 狭幅 `320x640` 近接時の `プレイヤー1` / `CPU` 頭上名前ラベルが水平または垂直に完全分離されること
2. `scripts/test_assets_and_docs.mjs` **Test 8** 追加:
   - `src/cutout.js` に `loadImageFromFile` が定義されていること
   - `censorMeta` が保持され、`deck-hurt-face-input` が `bakeFaceCensorToNewCanvas` で顔モザイク再保護していること
   - `src/style.css` で `.wh-3d-btn.wh-btn-hand` がベース（`none`）・`@media (max-width: 820px)`（`inline-flex`）の両方に揃っていること
   - `src/main.js`・`index.html` に旧 `30°回転` / `斜め壁は30°刻み` / `12ショット経過` が残存しないこと

### (4-2) パフォーマンス＆容量監査（前日 2026-12-28 比）

| 指標 | 2026-12-28 | **2026-12-29** | 差分 |
|---|---:|---:|---:|
| **`dist/` 総容量** | 63.56 MB (318ファイル) | **40.95 MB (261ファイル)** | **-22.61 MB (-35.6%)** |
| **`public/` 総容量** | 37.42 MB (298ファイル) | **38.46 MB (251ファイル)** | +1.04 MB（※プリセット技ポーズ＆変顔追加分、ファイル数-47） |
| **最大JSチャンク (`index-*.js`)** | 2,213 KB | **841.4 KB** | **-1,371.6 KB (-62.0%)** |
| **`ort-wasm` 22.8 MB 同梱** | あり（P0警告） | **解消済（0 KB）** | **CF Pages 25 MiB制限クリア** |
| **`src/style.css`** | 10,185行 / 274.4 KB / `!important` 1,260 | **10,675行 / 286.4 KB / `!important` 1,312** | +490行 / +12.0 KB / +52箇所 |
| **Viteビルド時間** | 34.36s | **20.43s** | **-13.93s (-40.5%)** |

**現在の容量TOPファイル**:
1. `assets/audio/bgm_ragdoll_dobattle.mp3`: **4,313.1 KB**
2. `assets/audio/bgm_findclone_thinking.mp3`: **4,189.9 KB**
3. `assets/audio/bgm_ohajiki_matchup.mp3`: **2,326.6 KB**
4. `assets/audio/bgm_tower_puzzle.mp3`: **1,878.6 KB**
5. `assets/audio/bgm_title_party.mp3`: **1,847.1 KB**
6. `assets/audio/bgm_athletic.mp3`: **1,753.8 KB**
7. `assets/audio/bgm_wallhole_thinking.mp3`: **1,690.7 KB**
   → **BGM 7曲合計 約 17.6 MB（`dist/` 全体の43%）**
8. `assets/ui/logo_title.png`: 883.6 KB（WebP化候補）
9. `assets/index-*.js`: 841.4 KB（動的 `import()` 分割候補）
10. `assets/stage/wallhole/tunnel_gate_toyblock{_fg,}.png`: 702.8 KB + 702.6 KB（WebP化候補）
11. `assets/ui/hud_round_burst.png`: 616.2 KB（WebP化候補）
12. `assets/vendor-pixi-*.js`: 613.9 KB
13. `icon-512.png`: 513.5 KB

### (4-3) 遊び方ガイド／操作方法図解ガイドと最新仕様の差分監査

| 箇所 | 変更前 | 実コード仕様 | 状態 |
|---|---|---|---|
| `src/main.js:370-402` (`GAME_INFO.wallhole`) | 旧 `30°回転`（5箇所）／`斜め脳カベ`／`▲ジャンプボタン` | **45°回転**／**床貫通斜めゲート**／**画面タップジャンプ**／PCキー＆右クリック・ホイール対応 | **修正済** |
| `index.html:1749`（おはじき徹底ガイド） | 旧 `12ショット経過でサドンデス` | `SUDDEN_DEATH_TURNS = 20`（残5警告） | **修正済** |
| `index.html:1736`（おはじきSPEED SP） | 「加速するほど威力＆貫通力UP」 | 反射数に応じ `44/38/34%` 以上で貫通KO | **修正済** |
| `index.html:1646`（操作方法図解ガイド） | コメント番号 `<!-- 1.5.`、セクション `1→2→🎮→3→4` | 見た目は問題なし（コメント整理済） | **軽微整理済** |
| `index.html:1657-1726`（3デバイス図解タブ） | タッチ・マウス・キーボード全5ゲーム記載 | 最新操作仕様と一致（PC `W/↑/Space`、`Z/X ,/.`、`Space` SP等OK） | **一致確認** |
| `pc_prep_wallhole.png`（左カード下部の必殺技表示） | 「必殺：大回転スイング」「必殺：横綱ヨロイ」表示 | おはじき専用必殺名だがGAME 04準備画面にも共通表示されている | P2（将来GAME 04時は「スピードLv/タイプ」など非表示または汎用化検討） |

### (4-4) アプリ販売／ストア公開準備チェック（前回からの進捗）

| 項目 | 2026-12-28 | **2026-12-29** | 残課題 |
|---|---|---|---|
| `viewport-fit=cover` | 対応済 | 対応済 | iOS実機ノッチ確認 |
| Service Worker (`public/sw.js`) | 未対応 | **対応済（Network-First + 自動版数採番）** | オフライン専用UI案内の充実 |
| `manifest.json`（`id`/`scope`/`maskable`） | 未対応 | **対応済**（Test 5で常時検証） | ストア向けスクショ素材整備 |
| WASM 25 MiB 制限回避 | P0ブロッカー | **解消済**（`dist` 40.95 MB） | なし |
| Capacitor 7 `android/`・`ios/` | 未生成 | 未生成（パッケージ導入済） | `npx cap add`＋`@capacitor/app`・`Info.plist`・`webglcontextlost` 実装 |
| MediaPipe外部CDN依存 | 未対応 | 未対応 | オフライン審査向けローカル同梱またはエラー誘導 |
| プライバシー・利用規約 | 整備済 | 整備済 | ストア提出前Data Safety／Privacy Label確認 |

### (4-5) コード健全性・デッドコード監査（**削除は一切未実行／承認用棚卸し一覧**）

前日の約4.55 MB（`logo_source.jpeg`, 非`_soft` VFX, 旧UI, 旧ボイス66本）は既にクリーンアップ済！

#### 今回の新規未使用候補（合計 **0.55 MB / 14ファイル** ※削除せず一覧のみ）
1. **旧スターター技ポーズ（移行前残骸・計 430.0 KB）**:
   - `public/assets/starters/action_roll_punch.png` (153.4 KB)
   - `public/assets/starters/action_roll_kick.png` (140.4 KB)
   - `public/assets/starters/action_roll_guard.png` (136.2 KB)
   - ※現行は `presets/roll_*.png` を参照中。
2. **旧サメ背ビレ画像（122.7 KB）**:
   - `public/assets/stage/wallhole/shark_fin_3d.png` (122.7 KB)
   - ※現行は `shark_fin_realistic_3d.png` を参照中。
3. **SVGアイコン未直接参照候補（10本・計 10.3 KB ※動的参照要再確認）**:
   - `scissors.svg`, `star.svg`, `stopwatch.svg`, `megaphone.svg`, `medal.svg`, `speaker.svg`, `fire.svg`, `heart.svg`, `shield.svg`, `lightning.svg`（`public/assets/icons/`）
4. **未使用旧ボイス**: **0本（0.0 KB）**

### (4-6) 今後夜間に追加できる新改善作業アイデア（前回から進化）
1. **GAME 04 先行入力バッファ（120ms）＆着地直前ジャンプ気持ちよさ検証**（3連ハードル＆`wall→hurdle→hurdle` の実プレイ快適化）
2. **変顔合成ユニット＋視覚テスト自動化（合成後PNGの透過欠け・顔領域外漏れ・モザイク再焼き込みピクセル検証）**
3. **CSS `@layer` 導入＆未使用ルール検出による `style.css`（10,675行）安全スリム化ベンチマーク**
4. **BGM 7曲のビットレート・LUFS音量正規化＆無音トリム実測レポート**
5. **GAME 03 `updateCpuAI` 準拠「SP込み通常テンポ」4タイプ総当たりベンチマーク**

---

## ⑤ 次の行動指針（P0 / P1 / P2）＆ `KNOWLEDGE_BASE.md` 更新・マージ判断

### P0（最優先・即 `main` 反映推奨）
- **`nightly/2026-12-29` に修正済みの2件**:
  1. 変顔（顔だけ登録）の `loadImageFromFile` 未定義クラッシュ修正
  2. 顔モザイク焼き込み済みキャラの「後から変顔変更」時の `censorMeta` 自動再焼き込み保護
- **判断ポイント**: **`nightly/2026-12-29` は P0〜P1 の実害バグのみを最小差分で修正＋94 PASS / 0 FAIL＋3解像度目視QA合格済みのため、`main` へそのままマージして本番反映＋`npm run verify:deploy` 実行することを強く推奨します。**

### P1（次サイクルで着手推奨）
- BGM MP3 7曲（17.6 MB）の軽量化（Opus併用 or 96〜112kbps最適化）
- Capacitor 7 ストア準備（`android/`・`ios/` 生成、`@capacitor/app`、`webglcontextlost`、`Info.plist` 文言）
- **旧アセット削除承認（任意・計 ~0.55 MB）**: 上記4-5の `action_roll_*.png` 3本・`shark_fin_3d.png` の削除可否判断

### P2（磨き込み・中長期）
- 狭幅 `320px` の開始演出バナー（`プ…` / `C…` 省略・枠端タッチ）のレスポンシブ調整
- GAME 04 準備画面の必殺技表示（おはじき専用名）の非表示・種目別化
- GAME 04 先行入力バッファ（120ms）＆「即再戦」UX強化
- GAME 05 の PixiJS v8 ビジュアル統一刷新、`style.css`（10,675行）の計画的分割
- GAME 03 SP込み通常テンポ4タイプ勝率再計測＆GAME 01 スマートAI再検証

### `docs/KNOWLEDGE_BASE.md` 自己更新内容（完了済）
- **(A) 新規知見**: `K-13`（`censorMeta` 再焼き込み）、`K-14`（CSS同詳細度後勝ち＆`@media` 両側統一）、`K-15`（`try/catch` 内の未定義関数静か死）、`K-16`（頭上名前ラベル重なり回避）、`K-17`（右クリック `e.button !== 0` ガード）の5件を追記。
- **(B) コミット済み仕様決定**: 本ブランチで実装・検証した修正一式をセクション3へ反映（94 PASS / 0 FAIL、`dist` 40.95 MB、`WEIGHT` 52.9%確認）。
- **(C) 次期バックログ＆巡回ログ**: 狭幅320px遷移バナー・BGM 17.6 MB・DO Hibernation SQLite・残余未使用14ファイル・GAME 03 SP込み再計測へ更新。
