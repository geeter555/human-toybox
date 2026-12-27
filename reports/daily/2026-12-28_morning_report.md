# HUMAN TOYBOX 夜間品質保証・バランス検証・監査レポート（2026-12-28）

- **実行日時**: 2026-12-28 03:00 JST（初回レポート／`reports/daily/` に前日分なし）
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ningen-battle-v3.8`
- **ベースブランチ**: `main`（`9134d53` — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2026-12-28`（コード・テスト修正コミット: `e381d0f`）
- **ビルド＆自動回帰テスト結果**: **63 PASS / 0 FAIL**（初回61件 → 今回+2件拡充）／ `vite build` 成功（34.36s, exit code 0）
- **AGENTS.md 遵守確認**: 既存ファイル・アセットの削除コマンド実行なし／UI重なり0px厳守／開始直列演出・顔モザイク焼き込み・配信セーフモード・VTuber透過PNG保護・P2P同期ペイロード互換をすべて維持

---

## ① 全要素・全行程のデバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | 初回実行 | 修正後実行 | 結果 |
|---|---:|---:|---|
| おはじきスマッシュ (`scripts/test_ohajiki_invariants.mjs`) | 26 PASS / 0 FAIL | **27 PASS / 0 FAIL** | OK（Test 27 `touchcancel` 追加） |
| ぐらぐらタワーバトル (`scripts/test_tower_invariants.mjs`) | 6 PASS / 0 FAIL | **6 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`scripts/test_ragdoll_invariants.mjs`) | 26 PASS / 0 FAIL | **27 PASS / 0 FAIL** | OK（Test 22 ポーズ時 `punchComboUntil` ＆ `WEIGHT` SP追加） |
| カベ穴＆ニセモノさがし (`scripts/test_wallhole_findclone_invariants.mjs`) | 3 PASS / 0 FAIL | **3 PASS / 0 FAIL** | OK |
| **合計** | **61 PASS / 0 FAIL** | **63 PASS / 0 FAIL** | **Vite本番ビルド PASS** |

- `scripts/prepare_voices.mjs`: 実況ボイスキャッシュ確認OK（全29ワード / engine: `voicevox`）。※`audio.js` の `COMMENTARY_VOICE_ENABLED = false` により再生は無効状態。
- ビルド警告:
  1. `lottie-web/build/player/lottie.js (14422:32)`: `Use of eval` 警告あり（`lottie_light.js` 切替検討）。
  2. `dist/assets/index-cjTk_WFs.js` が **2,213.09 kB**（gzip 618.94 kB）で500 kBチャンク上限警告。

### 1-2. 実機ヘッドレスブラウザ検証（Microsoft Edge + CDP / SwiftShader WebGL）

対象解像度: **PC `1280x860` / スマホ縦 `390x844` / スマホ横 `844x390`**（計29状態）

- **JS例外 (`pageErrors`)**: **0件**
- **ローカル404 / HTTPエラー (`>=400`)**: **0件**
- **コンソールエラー**: **0件**（SwiftShader環境の benign warning `OpenGL error checking is disabled` のみ1件）
- **開始直列演出チェック**: `battle-launch-transition` と `READY / GO` の重なり **0件**（`pc_battle_ohajiki.png` で `READY...` 単体表示、`pc_battle_bridge.png` で `GO!!` 単体表示を目視確認）
- **PixiJS v8 稼働確認**:
  - GAME 01 おはじきスマッシュ: `hasPixi: true`（PC `1280x722` / スマホ縦 `390x712`）
  - GAME 02 ぐらぐらタワーバトル: `hasPixi: true`（PC `1280x724`）
  - GAME 03 ぼこすかタイマンバトル: `hasPixi: true`（PC `1280x860` / スマホ横 `844x390`）
  - GAME 04 カベ穴シルエット抜け: `hasPixi: false`（Canvas 2D描画・PC `1280x729`）
  - GAME 05 増殖！ニセモノキャラさがし: `hasPixi: false`（Canvas 2D描画・PC `1280x784`）

#### 検証で検出した画面・コード事項

| 種別 | 箇所 | 内容 | 対応 |
|---|---|---|---|
| 実害バグ（修正済） | [src/game_ragdoll.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/game_ragdoll.js#L2243) | `setPaused(false)` のタイマーシフト配列に `'punchComboUntil'` が抜けており、3連パンチ中に設定モーダルを開くとコンボ猶予が消滅していた（`shiftTimersAfterSpFreeze` には記載あり） | 修正＆回帰テスト追加 |
| 実害バグ（修正済） | [src/physics_ohajiki.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/physics_ohajiki.js#L4174) | `touchcancel` イベントの登録・`destroy()` 解除が抜けており、iOS/Androidで着信・通知・画面端ジェスチャーによりタッチ中断されると照準ドラッグが固着する恐れがあった | 修正＆回帰テスト追加 |
| メモリリーク（修正済） | [src/deck_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/deck_store.js#L157) | `exportDeckAsPack` が `URL.createObjectURL(blob)` を解放（`revokeObjectURL`）していなかった | 1秒後に `revokeObjectURL` 追加 |
| iOS安全領域（修正済） | [index.html](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/index.html#L5) | `src/style.css` に `env(safe-area-inset-*)` が37箇所あるのに `viewport-fit=cover` が未指定だったため、iOSノッチ端末で全37箇所が `0px` 扱いになっていた | `viewport-fit=cover` 追加 |
| 仕様説明不一致（修正済） | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/ningen-battle-v3.8/src/main.js#L262) | `GAME_INFO.ragdoll` のガード回復説明が旧仕様「解除後1.2秒で耐久回復」のままだった（v12.26実仕様は2.4秒一定速自然回復） | 2.4秒仕様へ修正 |
| 旧名称混在（修正済） | `index.html`, `src/main.js`, `src/game_ragdoll.js`, `src/pose_rig.js`, `src/ragdoll_layout.js`, `scripts/prepare_voices.mjs` | 「真顔ハリセン大乱闘」「タイマンボコスカ設定」「タイマンボコスカ大乱闘王」等の旧名称・表記揺れが残存 | 「ぼこすかタイマンバトル／ぼこすかタイマン王」へ統一 |
| 初回読込フラッシュ（要改善） | `#screen-deck` | 初回起動で `loadSavedDeck()`（初期4体PNG生成）完了前にデッキ画面へ入ると、`#detail-fighter-img` が一時的に空 `src`（壊れ画像アイコン＋alt文字）になる | P2提案に記載 |
| 初期アイコン描画遅延（軽微） | `#screen-title` (`pc_title.png`) | CSSマスク（`gi-icon`）SVGの読込完了前は `ゲームスタート！` / `なにするゲーム？？` 内のアイコンが一時的に非表示（`sp_port_title.png` では正常表示） | P2（preload or inline SVG検討） |
| 疑似要素検知（誤検知確認） | `pc_battle_wallhole` (`btn-wh-*`) | DOM監査で `scrollWidth 124 > clientWidth 100` が5件検出されたが、原因は `.img-btn::after` の光沢スイープアニメーション（`btnGlossSweep`、`overflow: hidden` 内）であり視覚的な見切れはなし | 修正不要（QAスクリプト改善候補） |
| スティッキーCTA重なり | `sp_port_prep_ohajiki` (`390x844`) | 下部固定ボタン `btn-launch-match-mobile` がスクロール途中位置の `slot-tab-p1/p2` に 151x5px 重なる（`position: fixed; bottom: 0` の仕様上の重なり。`padding-bottom: 80px` 確保済） | 最下部スクロール時の余白を `96px` 程度にするか検討 |
| PCロビー縦スクロール | `pc_lobby.png` (`1280x860`) | 2段目カード（GAME 04/05/H-1 GP）の下部メタピルが初期表示領域からやや下へはみ出し縦スクロールが必要 | P2（PCのみ余白・サムネ高さ最適化で1画面収容可能） |

### 1-3. 静的アセット404チェック

- `index.html`, `src/`, `scripts/`（テスト除く）, `public/privacy.html`, `public/manifest.json` の全参照を走査し、**Missing refs: 0件**（404ゼロ）。

---

## ② ゲームバランスの検証および調整

### 2-1. GAME 03（ぼこすかタイマンバトル）4タイプ総当たり検証

合計270ptトレードオフの現実的な4特化ステ（例: `POWER: W58/P100/S56/R56` 等）で、完全対称AI（先攻バイアス除去・1本先取・最大35秒）のシミュレーションを実施。

| タイプ | 調整前 (N=120/type, std+ice) WR / SP/rnd | 調整後 (**N=240/type**, std) W-L-D | 調整後 WR（全試合） | 調整後 WR（決着のみ） | SP/rnd |
|---|---:|---:|---:|---:|---:|
| **ROLL** | 56.7% / **1.55** | 119-83-38 | 49.6% | **58.9%** | **1.43** |
| **POWER** | 44.2% / 0.83 | 124-98-18 | **51.7%** | 55.9% | 0.83 |
| **SPEED** | 43.3% / 1.08 | 101-115-24 | 42.1% | 46.8% | 1.03 |
| **WEIGHT** | **33.3%** / 1.05 | 83-131-26 | **34.6%** | **38.8%** | 0.97 |

#### 分析と今回実施した安全アッパー調整
- **問題構造**:
  1. `WEIGHT` のSP（`どすこいアースクエイク`）が基礎 `24HP` と低く（`POWER: 40`, `ROLL: 35`, `SPEED: 30+SP18%`）、スーパーアーマー `4.0秒` のうち約1.2秒が相手吹っ飛び・復帰中に消費されるうえ、`POWER` SPにアーマー貫通される。最大HP+10（110）は強キック1発（15HP）未満。
  2. `ROLL` は `rollPassive (1.35)` × `rollStat (1.12)` ＝ **1.512倍** のSP増加に加え、ジャストカウンター時にも `36 vs 28` の事前ボーナスが乗り **1発で最大54.4 SP** 獲得できる（他タイプの約1.9倍！）。そのため1ラウンド平均1.43〜1.55回SPを撃ち、さらに投げSP（35HP）がアーマーを素通りする。
- **今回 `nightly/2026-12-28` で適用した安全なアッパー調整（ナーフなし）**:
  - `src/game_ragdoll.js`: `WEIGHT` SP基礎ダメージ **`24 → 28`**、金剛スーパーアーマー持続 **`4000ms → 4600ms`**、`RAGDOLL_SP_TYPES.weight.spDesc` とヘッダーコメントも実数値へ同期（既存テスト26/26＋新テスト27/27 PASS）。
- **追加バランス調整提案（ユーザー判断後に実施推奨）**:
  1. `WEIGHT` パッシブ強化案: 最大HP `110 → 118`（既存 `test_ragdoll_invariants.mjs` Test 5の `maxHp === 110` 期待値の同時更新が必要）またはジャストカウンター基礎ダメージ `13 → 16`。
  2. `ROLL` 微調整案（ナーフのため未適用）: `rollPassive` `1.35 → 1.22`、カウンター基礎SP `36 → 30` に抑え、SP回転率を `1.15〜1.25回/rnd` 付近へ収束させる。
  3. `SPEED` RAGE整合案: `activeRush` の `microDmg`（6HP×3）にも `isCriticalSp`（1.15x）を反映すると他タイプSPと同等の逆転伸びになる。

### 2-2. GAME 01（おはじきスマッシュ）4タイプ・全サイズ・全ステージ・全カオス検証

- **ショット初速（通常 / SP）実測値 (`computeVelocityForShot().vel`)**:
  - `standard` / `ice`: `POWER: 41.2 / 66.7` | `WEIGHT: 38.0 / 57.8` | `SPEED: 43.5 / 150.1` | `ROLL: 38.5 / 58.5`
  - `stone`: `POWER: 29.7 / 56.1` | `WEIGHT: 27.4 / 48.6` | `SPEED: 31.3 / 126.1` | `ROLL: 27.7 / 49.1`
- **35%状態でのSP直撃比較（障害物なし）**:
  - `POWER`: +55%・壁貫通KO **YES**（自爆なし・NaN 0）
  - `WEIGHT`: +45%・KO no（アーマー付与型）
  - `SPEED`: +47%・KO no（2回反射型）
  - `ROLL`: `standard/ice` +40% / `stone` +28%（穴未開時は壁破壊＋崖際セーフ仕様通り）
- **横断36パターン（3ステージ × 3サイズ × 4カオスモード `standard / one_hit / gimmick_hell / hundred_slash`）**:
  - **異常値・NaN・スタック・壁すり抜け: 0件**
- **簡易直進AI総当たり（N=72/type・参考値）**:
  - 1回目: `WEIGHT 55.6% / POWER 54.2% / SPEED 45.8% / ROLL 43.1%`
  - 2回目: `WEIGHT 56.9% / ROLL 54.2% / POWER 52.8% / SPEED 34.7%`
  - ※直進AIのため `SPEED` の反射角度狙い・`ROLL` の穴方向投げを活かし切れず、小サンプルの揺らぎも大きい。反射角度と開いた穴を考慮したAIでの再検証を次回の改善提案に計上。
- **その他3ゲーム（GAME 02 / 04 / 05）**:
  - 自動回帰テスト全PASS（NaN 0、二重得点 0、マルチタッチ独立OK、シーソー角25°以内、全5壁・狭幅描画OK）。

---

## ③ 品質向上のための外部知見調査と改善案

2025〜2026年の最新技術知見（PixiJS v8、Capacitor 7、ブラウザAI背景削除、Cloudflare Workers+DO vs Supabase Realtime）を調査し、優先度・工数・期待効果付きで整理しました。

| 優先度 | 領域 | 改善案・外部知見 | 工数 | 期待効果 |
|---|---|---|---|---|
| **P0** | Cloudflare公開・容量 | `ort-wasm-simd-threaded.jsep-*.wasm`（22.79 MB）がCloudflare Pagesの1ファイル25 MiB制限に迫っているため、**CPU/WASM専用構成の除外・外部CDN遅延読込・Cache API永続キャッシュ**へ移行 | 中（1〜2日） | 25 MiB制限回避、初回ロード大幅短縮、モバイルメモリ圧迫低減 |
| **P1** | バンドル・CSP | `lottie-web` を `lottie_light.js` へ切替（`eval()` 警告除去）、`vite.config.js` の `manualChunks` で `pixi.js` / `matter-js` / `planck` / `@imgly/background-removal` を分割し、AI切り抜きはボタン押下時に動的 `import()` | 中（0.5〜1日） | 初期JS 2.21 MB → 推定1 MB未満へ削減、起動高速化、CSP適合 |
| **P1** | PixiJS v8 モバイル安定性 | `pixi_stage.js` で **モバイル時の `antialias: false` 検討・シーン遷移時の `app.renderer.texture.gc.run()` 実行**、`CanvasSource` のリサイズ再生成時の `texture.source.unload()` 徹底 | 小（0.5日） | iOS WKWebViewでのメモリ上限クラッシュ・GCスパイク防止 |
| **P1** | Capacitor 7 ストア対応 | `@capacitor/app` 導入による `appStateChange`（バックグラウンド時のBGM停止・自動ポーズ・Android戻るボタン）、`public/sw.js` によるオフラインキャッシュ追加 | 中（1日） | App Store / Google Play 審査通過率向上、着信・切替時の破損防止 |
| **P1** | リアルタイム対戦選定 | **アクション系（おはじき・ぼこすか・カベ穴）は Cloudflare Workers + Durable Objects**（エッジ低遅延・Hibernation APIで待機コスト極小・$5/月〜）、**ランキング・戦績・ロビー・通報管理は Supabase (Postgres)** のハイブリッド構成が最適（Supabase Realtimeの配信ファンアウト課金 `$2.50/100万通` は高頻度同期に不向き） | 大（段階実装） | 低遅延＆低ランニングコスト、将来のレート戦・Elo実装にも対応 |
| **P2** | AI切り抜き体験 | 推論・WASM初期化の **Web Worker 分離**＋FP16/INT8量子化モデル採用＋MediaPipe WASM/モデルのローカル/キャッシュ永続化（オフライン起動耐性） | 大（2〜3日） | 切り抜き中のUIフリーズ解消・2回目以降の待機ほぼ0秒 |
| **P2** | 演出・手触り | GAME 04/05 の PixiJS v8 統合、タイトルの `gi-icon` SVGの `<link rel="preload">` またはインライン化、PCロビー1画面収容レイアウト調整 | 中（1〜2日） | 全5ゲームのビジュアル・60fps品質完全統一、初期表示の欠け解消 |

参考出典: PixiJS v8 公式ドキュメント（Performance / GC / Destroy）、Capacitor 7 公式リリース要件（Node 20+ / Xcode 16+ / Android 15 target）、Cloudflare Durable Objects 公式料金＆Hibernation API、Supabase Realtime 公式料金（Broadcast課金）、ONNX Runtime Web最適化ガイド。

---

## ④ 追加の夜間定期監査（4-1〜4-6）

### (4-1) 自動回帰テストの自動拡充（実施済・`nightly/2026-12-28` コミット済）
1. `scripts/test_ragdoll_invariants.mjs` **Test 22** 追加:
   - ポーズ (`setPaused(true/false)`) を2秒挟んでも `punchComboUntil` がシフト維持されること
   - `WEIGHT` SP (`どすこいアースクエイク`) の威力（`>=26HP`）とアーマー残存（`>=3.8s`）が仕様と整合すること
2. `scripts/test_ohajiki_invariants.mjs` **Test 27** 追加:
   - `window` に `touchcancel` が登録され、`destroy()` で確実に解除されること（ドラッグ固着・リーク再発防止）

### (4-2) パフォーマンス＆容量監査

- **`dist/` 総容量**: **63.56 MB（318ファイル）**
- **`public/` 総容量**: **37.42 MB（298ファイル）**
- **`preview_rich/`（Git除外・`dist`外）**: 48.6 MB（27ファイル）※バックアップ・ディスク容量には影響

**容量上位アセット・チャンク（軽量化候補）**:

| ファイル | 容量 | 備考・改善候補 |
|---|---:|---|
| `dist/assets/ort-wasm-simd-threaded.jsep-CJtsIIQL.wasm` | **22,792 KB** (gzip 5,502 KB) | 最大リスク（CF Pages 25 MiB上限間近）。外部配信/遅延読込候補 |
| `dist/assets/audio/bgm_ragdoll_dobattle.mp3` | 4,313 KB | 96〜128kbps再エンコードまたはOpus併用で半減可能 |
| `dist/assets/audio/bgm_findclone_thinking.mp3` | 4,190 KB | 同上 |
| `dist/assets/audio/bgm_ohajiki_matchup.mp3` | 2,327 KB | 同上 |
| `dist/assets/ui/logo_source.jpeg` | **2,306 KB** | **未使用の元画像が `public/` から `dist/` へ混入** |
| `dist/assets/index-cjTk_WFs.js` | 2,213 KB (gzip 619 KB) | コード分割未設定（`manualChunks` / dynamic import対象） |
| `dist/assets/ort.*.bundle.min.{js,mjs}` (4本) | 計 ~1,566 KB | `.js` と `.mjs` の重複出力 |
| `public/assets/ui/logo_title.png` | 884 KB | WebP化／圧縮候補（約60〜75%削減見込） |
| `public/assets/ui/hud_round_burst.png` | 616 KB | WebP化／圧縮候補 |
| `public/icon-512.png` | 513 KB | 減色PNG最適化候補 |
| `public/assets/ui/hud_wing_p1.png` / `p2.png` | 443 KB / 428 KB | WebP化／圧縮候補 |
| `public/assets/vfx/ohajiki/*.png`（非 `_soft` 5本） | 計 805 KB | 未使用候補（4-5参照） |

- **メモリリーク監査**:
  - 5ゲーム全クラスに `destroy()` 実装あり、`pixiHost?.destroy()`・`timers?.clearAll()` を実施。
  - `src/pixi_stage.js:406` は `texture: false` を渡してグローバル `Assets` キャッシュ破壊を回避（設計妥当だが、10行目コメントの `texture: true` 記述と軽微なズレあり）。
  - `src/deck_store.js:158` の `URL.createObjectURL` 未解放は今回修正済。
  - `src/main.js` は `addEventListener` 274箇所 vs `removeEventListener` 10箇所（常駐SPA前提だが将来的にサブ画面破棄設計時は要注意）。
  - `src/audio.js` の `emptyCatch: 21`（音声未対応端末配慮だが主要読み込みエラーの観測性は低め）。

### (4-3) 遊び方ガイド／ヘルプと最新仕様の差分監査

| 箇所 | 記載内容 | 実コード仕様 | 状態 |
|---|---|---|---|
| `src/main.js:262` (`GAME_INFO.ragdoll`) | 解除後1.2秒で耐久回復 | v12.26以降、2.4秒で一定速自然回復（ガード中・硬直中も進行） | **修正済** |
| `src/game_ragdoll.js:12-15` ヘッダー | POWER +18%/36HP、WEIGHT 115HP/26HP+6s、SPEED -25ms/32HP+25%、ROLL +30%/32HP | 実コード（`RAGDOLL_SP_TYPES`）と完全不一致 | **修正済** |
| `index.html:488` / `src/game_ragdoll.js:2322` 等 | タイマンボコスカ設定 / 大乱闘王 / 真顔ハリセン大乱闘 | 現行名称は「ぼこすかタイマンバトル」 | **修正済** |
| `src/stages/ohajiki_stages.json` | `p1_spawn: (480, 664)`, `wallRadius: 415`, `ringOutRadius: 456` | `physics_ohajiki.js` は固定定数 `(500, 544)`, `426`, `478` を使用（JSONの座標は未参照） | 要整理（P2） |
| `index.html:1626`（総合ガイド） | 「解除後自然回復」 | 実際は解除を待たずガード継続・硬直中も2.4秒で一定速自然回復 | 要更新（P2・ガイド総仕上げ時） |
| `AGENTS.md:21` | `src/game_ragdoll.js: GAME 03 真顔ハリセン大乱闘` | 現行名称は「ぼこすかタイマンバトル」 | ユーザー承認後に更新推奨 |
| `src/ragdoll_layout.js:24` vs `index.html:1881` | 「右利き集中（右下4ボタン）」vs「右下4ボタン集中」 | 文言の軽微な揺れ | P2 |
| `src/style.css:6868` | コメント「真顔ハリセン大乱闘」 | 旧名称コメント残存 | P2（機能影響なし） |

※`index.html:1574` の「合計270pt固定」、`index.html:1615` の「12ショット経過でサドンデス」、`index.html:1606` の4タイプSP名称はいずれも実コードと一致を確認済。

### (4-4) アプリ販売／ストア公開準備チェック

| 項目 | 現状 | 未対応・必要作業 |
|---|---|---|
| `viewport-fit=cover` | **今回対応済** (`index.html:5`) | iOS実機でノッチ・ホームインジケーター余白を最終確認 |
| PWA `manifest.json` | 基本項目あり | `id`, `scope`, `orientation`, `categories`, `purpose: "maskable"` アイコン追加 |
| Service Worker / オフライン | **未対応**（`public/sw.js` なし） | キャッシュ戦略＋オフライン通知UIの実装 |
| Apple / Androidメタタグ | 一部のみ | `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` 追加 |
| Capacitor 7 プロジェクト | パッケージのみ導入済（`android/`・`ios/` 未生成） | `npx cap add android` / `ios`、`@capacitor/app` 導入（`appStateChange` / 戻るボタン） |
| 外部CDN依存 | MediaPipe WASM/モデル & Google Fonts をCDN読込 | ストア版・オフライン審査向けにモデル同梱 or オフラインフォールバック案内 |
| 配信・利用規約・プライバシー | `public/privacy.html` 整備済 | App Store Privacy Nutrition Label / Google Play データセーフティ / 連絡先メールアドレス表記確認 |
| オンライン切断対策 | `P2PRoomManager` に再接続3回・ブロック・サンプル差替あり（現在 `ONLINE_COMING_SOON = true`） | 対戦中の切断・タイムアウト復帰／不戦勝ハンドリングは本格サーバー化時に必須 |

### (4-5) コード健全性・デッドコード監査（**削除は一切未実行／承認用棚卸し一覧**）

- **孤立JSモジュール (`src/`)**: **0件**（全JSが相互参照あり）
- **`src/style.css` 技術的負債**: **10,185行 / 274.4 KB / `!important` 1,260箇所**、トップレベルで3回以上重複定義されたセレクタ11件（`.img-btn` 4回、`.lobby-game-card` 4回、`.title-cta-stack` / `.title-start-btn` / `.title-note` / `.mp-label` / `.ko-overlay` / `.ko-btn-row` / `.username-quick-bar` / `.hot-commentary-pop` / `.hot-commentary-text` 各3回）
- **死んだDOM参照**: `src/main.js:3444` の `document.getElementById('deck-quip-icon')`（HTML側に要素なし、`if` ガード済で無害）
- **`src/main.js:1082`**: オンラインポーズ分岐の `TODO` 残存

#### ユーザー削除承認待ち候補一覧（合計 約4.55 MB ※実行せず一覧のみ）
1. **最優先（即削減安全候補）**:
   - `public/assets/ui/logo_source.jpeg` (**2,306.3 KB** — ロゴ元画像・未使用で `dist/` 混入）
   - `public/assets/vfx/ohajiki/weight_hex_dome.png` (258.6 KB)
   - `public/assets/vfx/ohajiki/shock_ring.png` (181.5 KB)
   - `public/assets/vfx/ohajiki/burst_outer.png` (176.3 KB)
   - `public/assets/vfx/ohajiki/burst_core.png` (140.5 KB)
   - `public/assets/vfx/ohajiki/weight_crystal.png` (47.7 KB)
   - ※`_soft.png` 版のみ使用中（要念のため目視・全検索再確認）
2. **旧UIアセット未使用候補（計 ~468.2 KB）**:
   - `public/assets/ui/stage_bridge.jpg` (258.8 KB), `dash_pad.png` (62.0 KB), `arena_stage.jpg` (54.4 KB), `candy_pillar.png` (47.7 KB), `bumper_star.png` (23.3 KB), `panel_card.png` (7.9 KB), `btn_gold.png` (7.0 KB), `btn_orange.png` (6.7 KB), `btn_purple.png` (6.5 KB), `btn_blue.png` (6.4 KB), `btn_pink.png` (6.4 KB), `btn_green.png` (6.4 KB), `frame_9slice_pop.png` (1.3 KB)
3. **旧未登録ボイス音源（66ファイル・計 915.3 KB）**:
   - `public/assets/audio/voice/` 内の `manifest.json` 未登録 `.mp3` 一式（例: `chaos_onehit.mp3`, `climax_open.mp3`, `chaos_raid.mp3`, `raid_boss_down.mp3`, `harisen_hit.mp3` 等66本）
   - ※現在 `COMMENTARY_VOICE_ENABLED = false` のため、`manifest.json` 登録済の29本（1.72 MB）も休眠中（将来再収録まで保持か削除か判断推奨）
4. **絶対に削除NG（動的参照・ライセンス表記）**:
   - `public/assets/icons/stamps/*.svg`（``url('/assets/icons/stamps/${meta.id}.svg')`` で動的参照中）
   - `public/assets/icons/LICENSE_game-icons.txt`, `public/assets/fonts/LICENSES_FONTS.txt`
   - `public/assets/icons/*.svg` のうち `index.html` CSSマスクで動的参照されるアイコン群

### (4-6) 今後夜間に追加できる新改善作業アイデア
1. **静的404・旧名称・ガイド数値自動テスト (`scripts/test_assets_and_docs.mjs`)**: 今回手動スクリプトで走査した404チェック・旧名称残存・`GAME_INFO` 整合を `npm.cmd run build` に組み込み恒久自動化。
2. **おはじき「反射角度＆穴狙いスマートAI」による4タイプ真の勝率バランスベンチマーク**: 簡易直進AIではなく `SPEED` の反射・`ROLL` の穴投げも活かすAIで各タイプ・ステージ別の真の勝率を毎晩定量計測。
3. **スクリーンショットVisual Diff回帰（基準画像比較）**: 毎晩 PC/スマホ縦/スマホ横の主要画面を自動撮影し、前日基準画像とピクセル差分を出して意図しない1pxズレを即検知。
4. **デッキ初期読込中スケルトン＆`deck_store.js` IndexedDB容量クォータ監視**: 16体満杯・高解像度変顔/技ポーズ登録時の端末保存容量上限チェックと軽量化提案。
5. **BGM音量LUFS正規化・無音トリム監査**: 全7曲の音量差・ループ継ぎ目・無音区間を自動計測し、試合ごとの音圧差を解消。

---

## ⑤ 次の行動指針の提案（P0 / P1 / P2）

### P0（最優先・公開ブロッカー）
- **Cloudflare Pages 25 MiB 制限回避**: `ort-wasm-simd-threaded.jsep-*.wasm`（22.79 MB）の分離・外部配信またはCPU構成切替。
- **未使用大容量元画像 `logo_source.jpeg`（2.25 MB）の削除承認**（`public/` 外のバックアップフォルダへ退避推奨）。

### P1（UX・バランス・品質直結）
- **GAME 03 バランス最終調整の承認判断**: 今回 `WEIGHT` SPのみ安全アッパー（`24→28HP`, `4.0→4.6s`）適用済。依然として `ROLL 58.9%` vs `WEIGHT 38.8%` の差があるため、`ROLL` のSP増加倍率調整（`1.35 → 1.22`）および `WEIGHT` の最大HP（`110 → 118`）またはカウンター強化の採否判断をお願いします。
- **JSバンドル分割（`manualChunks` + AI切り抜き動的 `import()`）と `lottie_light.js` 移行**。
- **ストア準備**: `@capacitor/app` 導入・`public/sw.js` 作成・`manifest.json` 拡張・`android/` & `ios/` プロジェクト生成。
- **不要アセット棚卸し（4-5）の削除承認**（非 `_soft` VFX・旧UI画像・旧ボイス66本、計 ~2.2 MB 追加削減可能）。

### P2（磨き込み・中長期）
- デッキ画面の初回ロード完了前プレースホルダー改善（一瞬の壊れ画像表示ゼロ化）。
- タイトル `gi-icon` SVGの `<link rel="preload">` / インライン化。
- PC `1280x860` ロビーで全6カードがスクロールなしで収まる高さ調整。
- GAME 04/05 の PixiJS v8 統合と `src/style.css`（10,185行 / `!important` 1,260箇所）の段階整理。
- `ohajiki_stages.json` と `physics_ohajiki.js` 座標の完全一本化。
- 遊び方ガイド全体の最新仕様総仕上げ（`AGENTS.md` 方針通り、全ルール完了時に一括仕上げ）。

### `nightly/2026-12-28` の `main` 統合可否判断
- **推奨: 安全にマージ可能（低リスク・全63テストPASS）**
- 含まれる変更はいずれも再現確認済みのバグ修正・リーク修正・iOS安全領域修正・ガイド表記整合・安全側のアッパー調整（ナーフなし）・再発防止テスト2件追加の計11ファイル（`+83 / -25` 行）です。
- **確認ポイント**:
  1. `WEIGHT` の SP `24→28HP / 4.0→4.6s` アッパー調整をそのまま取り込むか（数値の微調整希望があれば反映可）。
  2. P0/P1（WASMサイズ対策・不要ファイル削除・`ROLL` 微調整）を次スプリントで進めるか。

---

## 作業ブランチ・差分・テスト最終サマリー

- **作業ブランチ**: `nightly/2026-12-28`（`main` から分岐、`main` は `9134d53` のまま未変更）
- **コミット**: `e381d0f` — `chore(nightly): 2026-12-28 QA fixes, doc sync, WEIGHT SP buff & regression tests`
- **変更ファイル（11ファイル / `+83`, `-25`）**:
  - `index.html`: `viewport-fit=cover` 追加、旧名称「タイマンボコスカ」→「ぼこすかタイマンバトル」統一
  - `src/main.js`: `GAME_INFO.ragdoll` 回復秒数 `1.2秒→2.4秒` 整合、旧名称コメント統一
  - `src/game_ragdoll.js`: `setPaused(false)` の `punchComboUntil` シフト漏れ修正、`WEIGHT` SP `24→28HP`＆アーマー `4.0→4.6s` アッパー調整、ヘッダー/`spDesc`/MVP称号整合
  - `src/physics_ohajiki.js`: `window` の `touchcancel` 登録＆`destroy()` 解除追加
  - `src/deck_store.js`: `exportDeckAsPack` に `URL.revokeObjectURL` 追加
  - `src/pixi_stage.js`, `src/pose_rig.js`, `src/ragdoll_layout.js`, `scripts/prepare_voices.mjs`: コメント・旧名称整合
  - `scripts/test_ohajiki_invariants.mjs`: Test 27（`touchcancel` 登録/解除）追加
  - `scripts/test_ragdoll_invariants.mjs`: Test 22（ポーズ中 `punchComboUntil` 維持＆ `WEIGHT` SP確認）追加
- **最終 `npm.cmd run build` 結果**: **exit code 0 / 63 PASS / 0 FAIL**（おはじき 27/27, タワー 6/6, ぼこすか 27/27, カベ穴&ニセモノ 3/3 / Vite build 34.36s）
