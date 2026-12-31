# HUMAN TOYBOX 夜間定期作業レポート（2027-01-01）

- **実行日時**: 2027-01-01 03:00 JST
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ゲーム開発\HUMAN_TOYBOX`
- **ベースブランチ**: `main`（`b9d32cc` — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2027-01-01`（**`main` へは未コミット・未プッシュ**）
- **ビルド＆自動回帰テスト結果**: `main` 122 PASS → **`nightly/2027-01-01` 全 123 PASS / 0 FAIL**（新規恒久 Test 30 追加）／ Vite本番ビルド成功（**37.81s**, 1,931モジュール）
- **5層セキュリティ＆ファジング監査結果**: **ALL PASS**（本番ヘッダー・Worker 403防御・SVG XSS/外部画像遮断・パックDoS防御・5種目通信NaN/権限・Hibernation横断レート制限・CI最小権限すべて確認／※Worker再デプロイのみ承認待ち）
- **チャット自動整理**: `node scripts/cleanup_old_nightly_chats.mjs` 完了（アーカイブ=**2件** / 保護・維持=**7件**）

---

## ⓪ 【最優先マスト報告】日次アクセス解析＆グロース診断（2027-01-01 03:01 JST）

※ `.env.local` の閲覧専用キー経由で取得（Share URL・トークン文字列は本レポートおよびGit追跡資産へ一切非露出）。

### (0-1) 確認時点のデータ状況のサマリ

| 指標 | 過去24時間 (24h) | 過去7日間 (7d) | 前回日次記録比 |
|---|---:|---:|---:|
| 訪問者数 (Visitors) | **21人** | **28人** | -6人 (vs 2026-12-31) |
| ページ閲覧数 (Views) | **22 PV** | **29 PV** | -6 PV |
| 直帰率 (Bounce Rate) | 0% | 0% | - |
| 平均滞在時間 | 29秒 | 23秒 | - |

- **流入元**: 24h `bing.com: 2` ／ 7d `t.co: 2`, `bing.com: 2`
- **国別**: 24h `US: 15`, `JP: 5`, `NO: 1` ／ 7d `US: 18`, `JP: 7`, `GB: 1`, `NO: 1`, `ES: 1`
- **デバイス**: 24h `laptop: 16`, `mobile: 5` ／ 7d `laptop: 22`, `mobile: 6`
- **ブラウザ／SNSアプリ内WebView (7d)**: `chrome: 19`, `edge: 3`, `firefox: 3`, `chromium-webview: 2`, `ios-webview: 1`
- **ランディングURL比率 (7d)**: 日本語 `/` = **28件（100%）** ／ 英語版 `/en/` = **0件（0%）**

#### ゲーム内10イベント転換ファネル（24h / 7d）

| ファネル段階 / イベント | 24h 回数 | 7d 回数 | 転換率・健全性指標 (24h / 7d) |
|---|---:|---:|---|
| `title_view`（タイトル表示） | 24 | 30 | タイトルのみ離脱比: **75% / 80%** |
| `lobby_enter`（ロビー突入） | 2 | 2 | タイトル→ロビー率: **8.3% / 6.7%** |
| `match_start`（試合開始） | **6** | **6** | 1アクティブ人あたり平均 **3戦 / 3戦** |
| `match_finish`（試合完走） | **6** | **6** | **試合完走率: 100% / 100%** |
| `cutout_open` → `cutout_save` | 0 → 0 | 0 → 0 | キャラ保存完了率: 0% / 0% |
| `online_room_action`（4桁ルーム） | 0 | 0 | オンライン利用率: 0% / 0% |
| `result_share`（決着画像保存/共有） | 0 | 0 | 完走後シェア率: 0% / 0% |
| `streamer_pack_action` / `lang_switch` | 0 / 0 | 0 / 0 | - |

- **種目別＆モード別内訳（7d Umami）**: `match_start.mode = cpu: 6` ／ `lobby_enter.lang = ja: 2` ／ `match_start.custom_fighter = false: 6` ／ `match_start.game = ragdoll: 5, ohajiki: 1` ／ `match_finish.duration_bucket = 30-90s: 3, 0-30s: 2, 90-180s: 1`
- **Worker本番累積プレイ集計 (`/stats/popular`)**: 通算 **6 / 50試合**（自動切替有効=`false`・現在バッジ表示=`bridge`）｜内訳: `ragdoll: 5`, `bridge: 1`, `ohajiki: 0`, `wallhole: 0`, `findclone: 0`（応答ヘッダー: `X-Popular-Cache: HIT`）
- **横長PV（通常動画30〜45秒）制作適期シグナル判定**: **🟡 データ蓄積フェーズ**（30日訪問=`28/150人`, 通算記録試合=`6/50戦`）— **まだ制作着手時期ではありません**。

---

### (0-2) 確認したデータ状況からの状況整理と見解（3層切り分け）

#### ① 確定事実（1次計測値・実コード根拠）
- 7日間の訪問 `28人` のうち `US: 18`（64%）・`laptop: 22`（79%）を占めるが、`lobby_enter` は `ja: 2` のみ、`match_start` は `cpu: 6`（全戦 `custom_fighter: false`）・**完走率100%**（全6戦が3分未満：`0-30s: 2 / 30-90s: 3 / 90-180s: 1`）。
- 英語版 `/en/` への着地は `0件`、`t.co`（X）2件と `bing.com` 2件が外部流入元として記録開始、アプリ内WebView（`chromium-webview: 2`, `ios-webview: 1`）からの訪問も実在。
- `cutout_open` / `online_room_action` / `result_share` はまだ **0件**。
- **`src/main.js:8930` (`match_start`) と `L8936` (`reportGamePlayForPopularity`) は同一箇所から発火**しているが、7d Umami は `ragdoll:5 / ohajiki:1`、Worker `/stats/popular` は `ragdoll:5 / bridge:1 / ohajiki:0`（`X-Popular-Cache: HIT`）と差異がある。

#### ② 実証・実務根拠（ゲームマーケ・解析運用知見）
- 公開直後の米国IP＋laptop集中＋`title_view:30→lobby_enter:2` の構図は、X/Bing等のリンクプレビュー・自動巡回・セキュリティスキャナが初見PVの大部分を占める初期公開サイトで典型的な現象であり、**実人間プレイヤーは「タイトルを通過した少数のJP訪問（2人→6戦完走・平均3戦/人）」がコア層**である可能性が高い。
- タイトル画面目視確認（`01_pc_title_ja.png`）では、中央にロゴと文字キャッチはあるものの「実写ポーズが物理で吹っ飛ぶ映像・GIF」の即時視覚訴求がない。インディーWebゲームの初期離脱研究では、初見訪問者が最初の2〜3秒で「何をするバカゲーか」を絵面で理解できるかが `title→lobby` 率を大きく左右する。
- Umami vs Worker集計の差異は、①Workerエッジキャッシュ（`max-age=3600`＝最大1h遅延）、②クライアント10秒クールダウン（`lastPopularReportAt < 10000`）、③`navigator.webdriver` 除外、④一部ブラウザ/拡張の `workers.dev` POST遮断、のいずれかで説明できる。

#### ③ 検証が必要な仮説
- **仮説1**: `JP: 7` のうち、残り5人がタイトル画面で離脱したのは「モバイルWebViewでゲーム内容が1秒で伝わらなかった」ためか、それとも単純にURL確認・身内テスト由来か（今後1〜2週間のショート動画流入増加後に `title→lobby` 率を比較検証）。
- **仮説2**: `match_start` で遊ばれた6戦すべてが `custom_fighter: false` なのは、初回3戦の満足後に初めて写真切り抜きへ進む心理障壁があるため。タイトル・ロビーだけでなく**初回完走後の「次は自分の写真・推しの立ち絵で戦ってみる？」ワンタップ導線**を強化すると `cutout_open` と `result_share` が立ち上がる可能性が高い。
- **仮説3**: `ohajiki: 1` が次回エッジキャッシュ更新後に Worker `/stats/popular` へ反映されるか、翌日（2027-01-02）のレポートで答え合わせが必要。

---

### (0-3) 次取るべきアクション

1. **ゲームUI/UX・導線改善（P1提案／データ蓄積と並行）**:
   - **タイトル画面の「2秒で分かる動くプレビュー」強化案**: 現在の静止画ロゴ下に、軽量ループWebP/GIF（または既存キャラ2体がぶつかり合うミニデモ背景）と短い1行サブコピー「写真・立ち絵が物理で吹っ飛ぶ！／4桁ルーム対戦OK」を追加検討（`title→lobby` 率改善）。
   - **完走後モーダル（決着直後）の導線強化**: せっかく完走率 **100%** なのに `cutout_open: 0`・`result_share: 0`。決着ボタン群で「決着スクープ画像をつくる！」と「次は自分の写真で戦う」の視覚優先度を検証。
2. **SNS（X・YouTube・TikTok）・ストア広報の次の一手**:
   - **今夜（20〜21時頃）**: ロードマップ通りスマホTikTok公式アプリから **第2弾クリーン版**（立ち絵参戦切り口）を投稿。
   - **第3弾ショート動画の切り口**: すでに実プレイで **`ragdoll`（ぼこすかタイマン）が 5/6戦（83%）** と最も遊ばれておりテンポも30〜90秒で高完走なので、**「ぼこすかの爆笑吹っ飛び＋決着スクープ（新聞号外＆犬神家クレーター）」** を第3弾フックにするのがデータ根拠上ベスト！
   - **英語版 `/en/` 集客テコ入れ**: 現在 `/en/` 着地 `0件`。itch.io 英語ページ説明文・X英語投稿で直接 `/en/` へのリンク＆#indiedev/#partygame を試す。
   - **横長PV制作タイミング判定**: **🟡 まだ制作着手不要**（30日訪問 28/150人・通算試合 6/50戦）。ショート3〜5本と Phase 1 実装を優先。
3. **次期アップデート開発優先度フィードバック**:
   - Phase 1-A『称号コレクション v2』は完了済み。次は **Phase 1-B『決着スクープ記念館（マイアルバム）』** を進めることで、現状 `0件` の `result_share` 動機づけ（アルバム収集欲）を直接底上げできる。

---

## ① 差分重点＋全行程デバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | ベース (`main` `b9d32cc`) | 修正後 (`nightly/2027-01-01`) | 状態 |
|---|---:|---:|---|
| おはじきスマッシュ (`test_ohajiki_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| ぐらぐらバランスタワー (`test_tower_invariants.mjs`) | 9 PASS / 0 FAIL | **9 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`test_ragdoll_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| カベ穴＆ニセモノかくれんぼ (`test_wallhole_findclone_invariants.mjs`) | 10 PASS / 0 FAIL | **10 PASS / 0 FAIL** | OK |
| 静的アセット・健全性・セキュリティ (`test_assets_and_docs.mjs`) | 29 PASS / 0 FAIL | **30 PASS / 0 FAIL** | **+1件拡充 (Test 30)** |
| **合計** | **122 PASS / 0 FAIL** | **123 PASS / 0 FAIL** | **Vite本番ビルド PASS (37.81s)** |

### 1-2. ヘッドレスEdge CDP実画面QA（全9ビュー高解像度目視済）

- **対象解像度**: PC `1280x860` / 極狭スマホ `360x740` / スマホ横 `844x390`（JA＋EN `/en/`）
- **エラー・例外・404・CSP違反**: `consoleErrors: []`, `pageExceptions: []`, `failedRequests: []`（**完全0件**）
- **複合連続操作シナリオA（おはじき→H-1GP→おはじき 非破壊確認）**:
  - おはじき準備で `#ohajiki-rule-picker` 表示 → H-1グランプリ準備で非表示＆「全種目標準ルールで公平に連戦します（個別設定は保持）」表示（PC・`360px`とも `overflowX: 0`）→ 再びおはじきへ戻ると表示復帰を確認。
- **複合連続操作シナリオB（破損localStorage投入耐性）**:
  - 起動前に `human_toybox_titles_v1` へ `__proto__`, `xss<script>`, `999999999`, `evil: 99` を仕込んで再読込 → 不正IDは初期称号「玩具箱の新入り」へ安全フォールバック、`totalMatches` は `1,000,000` 上限クランプ、`evil` キー除去、`({}).polluted === false`、カード `36/36`（隠し6種）・`360px` 4タブ1行収容（`lines: 1`, `h: 34px`）を確認。
- **前夜ペンディング追確認完了**: `GAME 04` スマホ横画面 `844x390`（`07_land_game04_ja.png`）の実機起動＆高解像度目視で、スタンプ吹き出し・上部HUD・`READY...`・下部 `左45°/右45°` すべて**重なり0px・見切れ0px**を確認！

### 1-3. 今回発見・修正した全不具合＆UI磨き込み（`nightly/2027-01-01` コミット）

| 優先度 | 種別 | 箇所 | 発見内容（1次根拠） | 修正内容・再検証結果 |
|---|---|---|---|---|
| **P1** | EN未翻訳（残存日本語） | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/main.js#L4822), [L4909](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/main.js#L4909) | `/en/` の `360px` 準備画面DOMスキャンで `空き枠1〜5`（＋全角 `＋`）および `ランダム` タイルが日本語のまま露出していた | `t(\`空き枠${s + 1}\`, \`Slot ${s + 1}\`)`・半角 `+`・`t('ランダム', 'Random')` へ修正。再実測で **`visibleJp: []`** を達成！ |
| **P2** | 視認性・コントラスト改善 | [src/styles/05_cutout_deck_latest.css](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/styles/05_cutout_deck_latest.css#L2575-L2582) | `#titles-modal` 隠し称号カード（黒背景 `#1e1b2e`）の条件文が `#94a3b8` でやや暗く、`360px` スマホで視認性が弱かった | 文字色を `#cbd5e1`（枠 `#64748b`、本体 `#f1f5f9`）へ引き上げ。再撮影目視（`03`/`04`）でくっきり判読OK！ |

#### 未修正・観察メモ（任意P2）
- **設定モーダルPC `1280x860` の下端スクロール**: `cardBottom: 826px` に対し `#btn-settings-done` の下端が `916px`（約 **90px下スクロール**、`cardScrollDiff: 189px`）。`.settings-footer-btns` を `sticky bottom: 0` にするか余白調整すると1画面収容可能。
- **英語種目名の軽微な表記ゆれ**: ロビー英語表記（`Ohajiki Smash` / `Wobble Tower` / `Slapstick 1v1` / `Panic Obstacle Run`）と `titles_store.js` 英語条件（`Flick Smash` / `Brawl` / `Obstacle Panic` / `Fakeout Hunt`）で名称が一部ズレている。次回i18n統一で揃えると自然。
- **`online_join` + `match_finish` の `onlineMatches` カウント重複**: オンライン1試合ごとに `onlineMatches` が +2 される構造（称号解放条件 `>=1` には影響なし）。

---

## ② ゲームバランスの検証および調整

- **物理定数差分確認**: 直近コミット `b9d32cc` でのゲームコード変更は称号判定用サマリ値（`myHits`, `myCounters`, `myHearts`, `maxHearts`, `wrongAttempts` 等）の受け渡しのみで、**全5種目の物理・ダメージ・判定定数変更は0件**。
- **実プレイ時間バランス評価**: 7d 全6戦が `0-30s: 2 / 30-90s: 3 / 90-180s: 1`（全戦3分以内・**完走率100%**）とパーティゲームとして理想的なテンポ。
- **調整判断**: 現在は `ragdoll: 5` に偏っており `bridge`/`wallhole`/`findclone` の母数が不足しているため、**安易な数値変更は見送り**、目標50試合のデータ蓄積後に勝率・完走率で再評価する。

---

## ③ 全5層セキュリティ＆プライバシー網羅監査・改善

### (3-A) 全利用サービス・クラウド＆公開面監査
- **Cloudflare Pages 本番HTTPヘッダー実測（`/` & `/en/`）**: `HTTP 200`, `HSTS max-age=31536000; includeSubDomains; preload`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `script-src` は `'unsafe-inline'` / `'unsafe-eval'` ゼロ（`'wasm-unsafe-eval'` のみ）— **全項目適合** ✅
- **`/sw.js` & `/robots.txt`**: `Cache-Control: public, max-age=0, must-revalidate`, `robots.txt` `200 / 76B` ✅
- **Cloudflare Workers 本番入口プローブ**:
  - `GET /stats/popular` → `200`（`X-Popular-Cache: HIT`, `X-Frame-Options: DENY`, `nosniff`, `HSTS`）✅
  - `GET /.env` → **`403`** ✅
  - 不正 `Origin` `/ws` Upgrade → **`403`** ✅
  - 不正 `Origin` `POST /stats/play` → **`403`** ✅
  - スキャナUA `sqlmap/1.7` → **`403`** ✅
- **秘密情報・Share URL・裏アカウントID非露出**: `src/`, `public/`, `index.html`, `workers/`, `scripts/fetch_daily_analytics.mjs`, およびビルド済み `dist/` 全体で **0件（完全クリーン）** ✅

### (3-B〜E) 今回特定・修正実装した全5層防御強化（`nightly/2027-01-01` コミット済）

| 層 | 対象ファイル | 発見したリスク | 実装した防御強化 |
|---|---|---|---|
| **層B** | [workers/room-relay/src/index.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/workers/room-relay/src/index.js) | ①`this.rateBuckets` (`WeakMap`) は DO Hibernation スリープ復帰時にリセットされ得る、②コールド起動同時POSTで `popularCountsCache` 初期化レースの可能性、③配列JSONの明示除外なし | **Cloudflare公式パターン：`ws.serializeAttachment()` へトークンバケット（`rlTokens`/`rlAt`）を保持**（SQLite消費0・スリープ横断バイパス不可）＋ `this.popularCountsPromise` 単一化＋`Array.isArray(msg)` 遮断（※**本番Worker未デプロイ・承認待ち**） |
| **層B** | [src/p2p_online.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/p2p_online.js), 全5ゲーム（`game_bridge.js`, `game_findclone.js`, `game_ragdoll.js`, `game_wallhole.js`, `physics_ohajiki.js`） | オンライン `onNetworkAction` に `NaN`/`Infinity`・極端座標/速度・不正 `actor`/`act`・非オブジェクト `fighter` の境界値検証が不足 | 全5種目で `actor === 'p1' \|\| 'p2'` 厳格検証、`NaN/Infinity` 排除＆物理範囲クランプ、`ragdoll` `act`/`chargeKind` ホワイトリスト化、`hello_fighter` 型ガード＆`lobby_poke` 長さ制限を実装 |
| **層C/D** | [src/cutout.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/cutout.js), [src/profile_avatar.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/profile_avatar.js) | ①`deserializeFighter` / `createPersistentImage` / `profile_avatar.js` に URLスキーム検証が無く、`data:image/svg+xml` や外部 `https://` トラッカーが混入し得る、②`stats`/`hull`/`title` の範囲・型・長さ上限無し、③4096px超画像爆弾ガード無し | `isSafeImageSource()`（ラスターbase64/`blob:`/同一オリジン相対パスのみ許可）を全画像入口へ導入、`stats [1..100]`・`hull ≤64点`・`title ≤24字`・`MAX_SAFE_IMAGE_DIM=4096` を強制実装 |
| **層C/D** | [src/deck_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/deck_store.js), [src/titles_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/titles_store.js) | ①`parsePackFileToFighters` にファイル容量・件数上限が無く巨大JSONでタブOOM/フリーズの余地、②`exportDeckAsPack` が `censorMeta` を落としていた、③`titles_store` のカウンタ上限無し | パック **32MB上限＆16体上限スライス（デコード前）**、**`censorMeta` エクスポート維持**（読込後の顔モザイク再焼き込み保護継続）、`titles_store` `1,000,000` 上限クランプ |
| **層E** | [.github/workflows/ci.yml](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/.github/workflows/ci.yml) | 明示的な最小 `permissions` および `timeout-minutes` が未設定 | `permissions: contents: read` および `timeout-minutes: 15` を追加 |

- **層D（カメラ解放・プライバシー）**: `src/main.js:2616` `stopSelfieCameraStream()` での全トラック `.stop()` ＆ `srcObject = null` 維持、`result_collage.js` の `isSilhouetteMasked` 全経路尊重、`renderTitlesModal()` の完全 `textContent` 描画（DOM XSS 0件）を確認。
- **層E（`npm.cmd audit --omit=dev` 結果）**: **6件**（`tar@7.5.24` [high, via `@capacitor/cli@7.6.11`]、`zod@3.25.76` [high, via `@imgly/background-removal@1.5.8`]、ほか `glob`/`minimatch`/`@isaacs/nonrecursive-glob-match`）。いずれも **本番配信 `dist/` には非同梱**（Test 3 検証済：ブラウザ側ではCDN固定URLまたはローカルTF.js/MediaPipeを使用）。破壊的変更 `--force` は危険なため未実行。将来のCapacitor 8移行時に `tar` 更新を検討推奨。
- **攻撃ファジング検証（`fuzz_check.mjs`）**: **ALL PASS**（PII除去・`?relay=`遮断・`NaN`/負数/`__proto__`無害化・SVG/https/jsスキーム遮断・`stats/hull`クランプ）。

---

## ④ 革新技術のスカウト＆グローバルスキル自律習得

1. **Cloudflare DO WebSocket Hibernation 横断レート制限（一次資料確認済）**: `ws.serializeAttachment()` へトークンバケットを格納する設計を `gamedev-engines-2d-3d` へ統合し、今夜の Worker コード強化へ即適用。
2. **MediaPipe `FaceLandmarker` 478点 + 52種 ARKit `blendshapes` ゲーム応用**: `outputFaceBlendshapes: true`・`outputFacialTransformationMatrixes: true`・`640×480` 縮小入力＋Lerp平滑化の実装パターンを `gamedev-engines-2d-3d` へ統合（次期大型アプデ「顔面福笑い」即戦力！）。
3. **Steam Next Fest 2025–2026 実測ベンチマーク**: 出展急増（4,300〜7,300+件）・中央値WL 200〜806・事前WL相関 `r≈0.825`・Demo→WL転換率 `15〜19%`・即時プレイ可能Web体験版ループを `gamedev-publish-marketing` へ統合。
4. **候補観察（要API実在検証）**: **Rapier 2D (WASM) + XPBD 軟体変形** と **WebGPU / WebNN** — 次世代2D/3Dパーティゲームの候補として引き続き動向追跡（`SoftBodyDesc` 等の最新npm APIは採用時に一次検証）。

---

## ⑤ 追加の夜間定期監査（5-1〜5-6）

- **(5-1) 自動回帰テスト拡充**: [scripts/test_assets_and_docs.mjs](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/scripts/test_assets_and_docs.mjs) に **Test 30**（5層セキュリティ強化回帰）を追加 → **123 PASS / 0 FAIL**。
- **(5-2) パフォーマンス＆容量監査（前日 2026-12-31 朝比）**:
  - `dist/`: 32.93 MB → **33.70 MB (295件)** ／ `public/`: 28.70 MB → **29.22 MB (274件)**
  - 初期JS (`index-*.js`): 312.69 KB (gzip 96.93 KB) → **321.78 KB (gzip 99.20 KB)**（`+9.09 KB`：称号コレクション36種＋セキュリティ強化分）
  - CSS: 12,500行 / 331 `!important` → **13,161行 / 344 `!important`**（称号コレクションモーダルCSS追加分）
  - Viteビルド: **37.81s**（1,931モジュール）
- **(5-3) 遊び方ガイド／操作図解／規約／EN差分監査**: `src/guide_data.js` 旧用語 **0件**（全44項目維持）、EN `360px` 準備画面 `visibleJp: []`。
- **(5-4) アプリ販売／ストア公開準備**: 夢現・itch.io公開済・厳格CSP/HSTS/2FA完了。残課題は Capacitor 7 `android/`・`ios/` 生成（全機能完了後方針）と `npm audit` `tar` 開発依存整理。
- **(5-5) デッドコード・未使用アセット棚卸し（削除コマンド実行0件）**: 旧 `fourkoma` 残存参照 **0件**（完全整理済）。新規要削除候補なし。
- **(5-6) 次回夜間の新検証アイデア**:
  1. Umami vs Worker `/stats/popular` の `ohajiki: 1` キャッシュ反映答え合わせ＆`title→lobby` 改善効果比較
  2. `titles_store.js` 英語種目名表記ゆれ統一＆PC設定モーダル `sticky` フッター収容検証
  3. 決着スクープ3構図への `censorMeta` 焼き込み＋`isSilhouetteMasked` 実機ピクセル検証（Test自動化）
  4. 「顔面福笑い」プロトタイプ向け `FaceLandmarker` 478点＋ARKit Blendshapes ベンチマーク

---

## ⑥ 次の行動指針（P0 / P1 / P2）＆ 台帳更新・`main` 統合判断

- **P0（致命的）**: **0件**（完全クリーン）
- **P1（`nightly/2027-01-01` 修正済・`main` 統合推奨）**: 全5層セキュリティ強化一式（Test 30）＋ EN `360px` 未翻訳修正（`空き枠1〜5`/`ランダム`）＋ 隠し称号カード視認性改善
- **P2（次回検討）**: ①タイトル画面への「2秒で分かる動くプレビュー」追加（`title→lobby 6.7%` 改善） ②決着後モーダルの写真登録／スクープ保存導線強調（`cutout_open`/`result_share` 起爆） ③PC設定モーダル下端90pxスクロール解消 ④`titles_store.js` 英語種目名表記ゆれ統一 ⑤`onlineMatches` カウント重複整理
- **`docs/KNOWLEDGE_BASE.md` 差分上書きマージ**: 完了済（旧 `v20.9〜v20.12` ログを [HISTORY_ARCHIVE.md](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/docs/HISTORY_ARCHIVE.md) へ移送し、最新5件＆数値・知見を統合・上限42KB以下厳守）。

---

## ご判断・決定いただきたい事項

1. **データ分析に基づく次アクション＆横長PV判定**: 横長PVは **🟡 まだ蓄積フェーズ（28/150人・6/50戦）** のため着手見送りのまま、①今夜TikTok第2弾投稿 ②第3弾ショートを最人気 **`ragdoll`（ぼこすか）× 決着スクープ画像** の切り口で企画 ③タイトル画面の「動くプレビュー」＆決着後の「スクープ保存/自分写真」導線強化の検討、で進めてよろしいでしょうか？
2. **`nightly/2027-01-01` の `main` 統合＆本番反映可否**: 全5層セキュリティ強化（Test 30・123 PASS）・EN未翻訳修正・隠し称号視認性改善を **`main` へマージ＆プッシュ（＋`verify:deploy` 検証）** してよろしいでしょうか？
3. **Cloudflare Worker 本番再デプロイ承認**: `workers/room-relay/src/index.js`（Hibernation横断トークンバケット＋コールド起動レース防止）は現在ローカル `nightly/2027-01-01` のみ反映済みです。`main` 統合時に **Worker本番再デプロイ（`wrangler deploy`）** も実施してよろしいでしょうか？
