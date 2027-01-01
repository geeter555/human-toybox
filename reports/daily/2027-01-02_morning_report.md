# HUMAN TOYBOX 夜間定期作業レポート（2027-01-02）

- **実行日時**: 2027-01-02 03:00 JST
- **対象リポジトリ**: `c:\Users\金栄輝\Desktop\ゲーム開発\HUMAN_TOYBOX`
- **ベースブランチ**: `main`（`a1bf52e` — 未コミット変更なし・無変更維持）
- **作業ブランチ**: `nightly/2027-01-02`（**`main` へは未コミット・未プッシュ**）
- **ビルド＆自動回帰テスト結果**: `main` 125 PASS → **`nightly/2027-01-02` 全 126 PASS / 0 FAIL**（新規恒久 Test 33 追加）／ Vite本番ビルド成功（**19.35s**, 1,940モジュール）
- **5層セキュリティ＆ファジング監査結果**: **ALL PASS**（本番ヘッダー・Worker 403/400/413防御・記念館SVG/https/XSS注入遮断・H-1段位フロア割れ＆`__proto__`防御・IDB接続解放・秘密情報/裏ID非露出すべて確認／※Worker `Content-Length` 防御デプロイのみ承認待ち）
- **チャット自動整理**: `node scripts/cleanup_old_nightly_chats.mjs` 完了（アーカイブ=**2件** / 保護・維持=**8件**）

---

## ⓪ 【最優先マスト報告】日次アクセス解析＆グロース診断（2027-01-02 03:00 JST）

※ `.env.local` の閲覧専用キー経由で取得（Share URL・トークン文字列は本レポートおよびGit追跡資産へ一切非露出）。

### (0-1) 確認時点のデータ状況のサマリ

| 指標 | 過去24時間 (24h) | 過去7日間 (7d) | 前回日次記録比 |
|---|---:|---:|---:|
| 訪問者数 (Visitors) | **10人** | **38人** | 24h -11人 ／ **7d +10人** (vs 2027-01-01) |
| ページ閲覧数 (Views) | **17 PV** | **46 PV** | 24h -5 PV ／ **7d +17 PV** |
| 直帰率 (Bounce Rate) | 0% | 0% | - |
| 平均滞在時間 | 21秒 | 22秒 | - |

- **流入元**: 24h `t.co: 1` ／ 7d `t.co: 3`, `bing.com: 2`
- **国別**: 24h `US: 5`, `JP: 5` ／ 7d `US: 23`, `JP: 12`, `NO: 1`, `GB: 1`, `ES: 1`
- **デバイス**: 24h `laptop: 6`, `mobile: 4` ／ 7d `laptop: 28`, `mobile: 10`
- **ブラウザ／SNSアプリ内WebView (7d)**: `chrome: 25`, `firefox: 3`, `edge: 3`, `ios-webview: 2`, `chromium-webview: 2`, `ios: 2`, `crios: 1`
- **ランディングURL比率 (7d)**: 日本語 `/` = **38件（100%）** ／ 英語版 `/en/` = **0件（0%）**

#### ゲーム内10イベント転換ファネル（24h / 7d）

| ファネル段階 / イベント | 24h 回数 | 7d 回数 | 転換率・健全性指標 (24h / 7d) |
|---|---:|---:|---|
| `title_view`（タイトル表示） | 15 | 45 | タイトルのみ離脱比: **66.7% / 75.6%** |
| `lobby_enter`（ロビー突入） | **5** | **7** | タイトル→ロビー率: **33.3% / 15.6%**（前日7d 6.7%から大幅改善！） |
| `match_start`（試合開始） | **5** | **11** | 1アクティブ人あたり平均 1戦 / 1.57戦 |
| `match_finish`（試合完走） | **0** | **6** | **試合完走率: 0% / 54.5%**（※重要観測点） |
| `cutout_open` → `cutout_save` | 0 → 0 | 0 → 0 | キャラ保存完了率: 0% / 0% |
| `online_room_action`（4桁ルーム） | **2** | **2** | オンライン利用率: **40% / 28.6%**（`create: 1`, `join_invite: 1` 初観測！） |
| `result_share`（共有導線） | **1** | **1** | 完走後シェア率: - / 16.7%（`modal_line_room: 1` 初観測！） |
| `streamer_pack_action` / `lang_switch` | 0 / 0 | 0 / 0 | - |

- **種目別＆モード別内訳（7d Umami）**: `match_start.game = ragdoll: 7 / ohajiki: 3 / bridge: 1`、`match_start.mode = cpu: 11`、`match_start.custom_fighter = false: 11`、`match_finish.duration_bucket = 30-90s: 3 / 0-30s: 2 / 90-180s: 1`、`lobby_enter.lang = ja: 7`
- **Worker本番累積プレイ集計 (`/stats/popular`)**: 通算 **12 / 50試合**（自動切替有効=`false`・現在バッジ表示=`bridge`）｜内訳: `ragdoll: 7`, `bridge: 3`, `ohajiki: 2`, `wallhole: 0`, `findclone: 0`（応答ヘッダー: `X-Popular-Cache: HIT`）
- **横長PV（通常動画30〜45秒）制作適期シグナル判定**: **🟡 データ蓄積フェーズ**（30日訪問=`38/150人`, 通算記録試合=`12/50戦`）— **まだ制作着手時期ではありません**。

---

### (0-2) 確認したデータ状況からの状況整理と見解（3層切り分け）

#### ① 確定事実（1次計測値・実コード根拠）
- 昨日比で7d訪問者は **28 → 38人（+10人）**、JP比率も上昇し（24hは US:5 / JP:5 の半々）、**`title_view → lobby_enter` 転換率が 24h で `33.3%`（7d 6.7%→15.6%）へ急改善**。
- **初の4桁オンラインルーム利用（`create: 1` + `join_invite: 1`）＋LINE招待シェア（`modal_line_room: 1`）が記録**された。ただし `match_start.mode` は `cpu: 11` のみで `online` 試合開始はまだ `0件`。
- **`reportGamePlayForPopularity`（Worker `/stats/play`）は `src/main.js:8999` の試合開始時に発火**するため、Worker通算 `6 → 12 (+6)` は昨日の残キャッシュ `ohajiki:1`＋本日 `match_start:5` と整合している（全5種目の `onFinish` コールバックも実コード確認済）。
- **`cutout_open` は 7d でも 0件**（全11戦 `custom_fighter: false`）。英語版 `/en/` 着地も依然 `0件`。

#### ② 実証・実務根拠（ゲームマーケ・解析運用知見）
- 24h `match_start: 5` に対し `match_finish: 0` なのは、Umami自体が `match_start` を正常送信している以上、**①動作確認の途中離脱、または②初回起動直後の数ターンで閉じられた（あるいはPhase 1反映タイミングの短期揺れ）** の可能性が高い。
- ブラウザゲーム研究では、**冷たいSNS流入の60〜80%が静的タイトル画面で離脱（10秒超滞留でも押さない「ソフトバウンス」含む）** する。平均滞在21秒＋タイトル離脱比75.6%はまさにこの典型構造に合致する。
- `ragdoll`（ぼこすか）が **7/11戦（64%）** と圧倒的に選ばれている一方、`wallhole`・`findclone` は 0回。種目間の認知／選びやすさに偏りが出始めている。

#### ③ 検証が必要な仮説
- **仮説1（オンライン離脱点）**: `create: 1` → `modal_line_room: 1` → `join_invite: 1` まで進んだのに `match_start.mode: online` が `0` なのは、「相手が招待URLから入った後に準備OK／ホスト開始の導線に迷った」か「テスト後にそのまま閉じた」ためか。次回実データで `matched` → `match_start(online)` の通過率を追う価値がある。
- **仮説2（`match_finish: 0` の正体）**: 実コード上で決着経路（`onFinish` → `recordSoloGpRun` → `evaluateAndUnlockTitles` → `match_finish`）に例外が起きていないか、明日 `match_finish` が再び増えるか（＋次回QAでライブ完走までE2E実証）で切り分ける。
- **仮説3（写真切り抜き0件）**: プリセットキャラだけで遊ぶ初見プレイヤーは満足しても「自分の写真を作る」タイミングを逃しやすい。決着後の導線で写真作成・スクープ保存・記念館をどう見せるかで `cutout_open` / `result_share` が大きく動く可能性がある。

---

### (0-3) 次取るべきアクション

1. **ゲームUI/UX・導線改善（P1/P2提案）**:
   - **タイトル画面「2秒で分かる動くプレビュー」**: 24hの `title→lobby` は改善したが、7d 75.6%のソフトバウンス対策として、ミュート初期・超軽量ループで実写キャラが暴れる背景/ミニ演出の導入が最有力。
   - **4桁ルーム合流後＆決着後導線の観察**: せっかく `create → join_invite → LINEシェア` が初成立したので、オンライン待機室で「ホストが開始を押す」表示や招待リンクのコピー完了感を引き続きモニタリング。決着後は「写真を作って再戦！」「スクープ記念館へ保存！」の強調を次期検討。
2. **SNS（X・YouTube・TikTok）・ストア広報の次の一手**:
   - **用意済みの純実機プレイ映像6本（`preview_rich/x_clips/`）の日分け投稿開始**: まず圧倒的1番人気の **`ragdoll`（ぼこすか）** と、まだ0回の **`wallhole` / `findclone`** を織り交ぜて偏り解消＆反応比較を狙う。
   - **英語版 `/en/` の初動ゼロ打破**: itch.io 英語ページ説明文・X英語投稿で直接 `https://human-toybox.pages.dev/en/` を訴求するテスト投稿を実施。
   - **横長PV制作タイミング判定**: **🟡 まだ制作着手不要**（30日訪問 38/150人・通算試合 12/50戦）。ショート動画連投とデータ蓄積を優先。
3. **次期アップデート開発優先度フィードバック**:
   - Phase 1-A/1-B/1-C（称号40種・記念館24枚・H-1段位認定）がすべて揃ったため、次は **①タイトル動くプレビュー＆初期チャンク軽量化（`gp_rank_store.js` 認定証レンダラー動的分離）** か、**②大型アップデート第1弾（顔面福笑い／カオスモード／追加ステージ）** のどちらを優先するか判断時期。

---

## ① 差分重点＋全行程デバッグ・検証結果

### 1-1. 自動回帰テスト・本番ビルド（`npm.cmd run build`）

| テストスイート | ベース (`main` `a1bf52e`) | 修正後 (`nightly/2027-01-02`) | 状態 |
|---|---:|---:|---|
| おはじきスマッシュ (`test_ohajiki_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| ぐらぐらバランスタワー (`test_tower_invariants.mjs`) | 9 PASS / 0 FAIL | **9 PASS / 0 FAIL** | OK |
| ぼこすかタイマンバトル (`test_ragdoll_invariants.mjs`) | 37 PASS / 0 FAIL | **37 PASS / 0 FAIL** | OK |
| カベ穴＆ニセモノかくれんぼ (`test_wallhole_findclone_invariants.mjs`) | 10 PASS / 0 FAIL | **10 PASS / 0 FAIL** | OK |
| 静的アセット・健全性・セキュリティ (`test_assets_and_docs.mjs`) | 32 PASS / 0 FAIL | **33 PASS / 0 FAIL** | **+1件拡充 (Test 33)** |
| **合計** | **125 PASS / 0 FAIL** | **126 PASS / 0 FAIL** | **Vite本番ビルド PASS (19.35s)** |

### 1-2. ヘッドレスEdge CDP実画面QA＆複合連続操作ファジング

- **対象解像度**: PC `1280x860` / 極狭スマホ `360x740` / スマホ横 `844x390`（JA＋EN `/en/`）
- **エラー・例外・404・CSP違反**: `consoleErrors: []`, `pageExceptions: []`, `failedRequests: []`（**完全0件**）
- **複合連続操作シナリオA（破損 `localStorage` ＋ 悪意 IndexedDB 注入耐性）**:
  - `human_toybox_gp_rank_v1` へ `points: 10, tierIdx: 5`（フロア割れ）・`totalRuns: 999999999`、`human_toybox_titles_v1` へ `__proto__`・`<img onerror>`、`HumanToyboxScoopAlbum_DB` へ `data:image/svg+xml`・`https://evil.example/tracker.jpg`・`<img src=x onerror=...>` 混入ラスター1件を同時投入し再読込。
  - 結果：**五段フロア `1750pt` 自動保護（降段ゼロ）・`polluted: false`・不正2件完全ドロップでカード `1/24`・`injectedImgs: 0`・`xssTriggered: false`・2段階削除UI切替正常**。
- **高解像度目視確認結果**:
  - `02_pc_gp_cert_ja.png` / `06_ja360_gp_cert.png` / `08_en360_gp_cert.png` / `re_01_ja360_gp_cert.png`: 認定証1280×720描画・朱肉ハンコ非干渉・3ボタン1行整列・**修正後「直近査定：0 pt（五段・降段なし）」完璧1行化**を目視確認！
  - `03_pc_album_ja.png` / `04_pc_album_detail_ja.png`: 記念館グリッド・詳細・2段階削除確認の重なり0px＆XSS安全表示を目視確認！
  - `re_03_en360_titles.png`: **修正後 隠し称号半角 `???`・`Ohajiki Smash` 統一・`visibleJp: []`・コントラスト良好**を目視確認！
  - ※ `re_02`（EN 360px 準備画面）と `re_04`（横844x390記念館）はヘッドレスCSS遷移アニメ途中のキャプチャだったため、DOM数値（`overflowX: 0`, `visibleJp: []`, `opened: true`）にて健全性確認済（次回スクリプトで遷移終了待機を改善）。

### 1-3. 今回発見・修正した全不具合＆品質改善（`nightly/2027-01-02` コミット）

| 優先度 | 種別 | 箇所 | 発見内容（1次根拠） | 修正内容・再検証結果 |
|---|---|---|---|---|
| **P1** | EN残存全角＆表記ゆれ | [src/titles_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/titles_store.js), [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/main.js#L9636) | ①EN画面の隠し称号が全角 `？？？` のまま6件検出、②`Flick Smash` / `Obstacle Panic` / `Fakeout Hunt` / `Find the Faker` が正式英語種目名とズレ | 半角 `???` 化＆全5種目英語名を `Ohajiki Smash` / `Wobble Tower` / `Slapstick 1v1` / `Panic Obstacle Run` / `Clone Hide & Seek` へ統一。再実測で **`visibleJp: []` & `hasOld: false`**！ |
| **P2** | 360px孤立1文字改行 | [src/main.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/main.js#L10110) | `06_ja360_gp_cert.png` で `（五段 フロア保護により降段な` / `し）` の孤立改行が発生 | `直近査定：${sign} pt（${rankLbl}・降段なし）` へ簡潔化。再実測で **`h: 15px`（完璧1行）** 目視確認！ |
| **P2** | 初期壊れアイコン | [index.html](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/index.html#L662) | `01_pc_gp_prep_ja.png` で `#prep-p1-avatar-img` の `src` 未設定により一瞬壊れ画像アイコンが表示 | 1×1透過GIFデータURLを初期 `src` へ付与し **`complete: true, naturalWidth: 1`** 確認！ |
| **P2** | 統計重複カウント | [src/titles_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/titles_store.js#L525) | `online_join` と `match_finish` 双方で `onlineMatches += 1` され1試合が+2計上されていた | `online_join` 側の加算を除去（`online_host_star` 解放は維持）。 |
| **P2** | 接続リーク防止 | [src/scoop_album_store.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/src/scoop_album_store.js) | `listScoops` / `saveScoopEntry` / `deleteScoopEntry` で開いた IndexedDB 接続が未 `close()` | 3箇所すべて `finally { db?.close(); }` 解放を追加。 |

#### 未修正・観察メモ（任意P2）
- **設定モーダルPC `1280x860` の下端スクロール**: `#btn-settings-done` の下端が `930px`（`860px` より約70px下）にあり、少しスクロールが必要。`sticky bottom: 0` 化は次回検討候補。
- **`gp_rank_store.js:335` 明朝体フォント指定**: `Shippori Mincho B1` / `Noto Serif JP` は外部Google Fonts未読込のためOS既定明朝体（`Yu Mincho` 等）へフォールバック動作（通信節約の観点で問題なし）。

---

## ② ゲームバランスの検証および調整

- **Phase 1-C『H-1グランプリ段位認定』シミュレーション検証（`src/gp_rank_store.js`）**:
  - 全5種目「つよい」全勝（内容ボーナスあり）→ **11周** で皆伝（基本のみ **13周**）
  - 全5種目「ふつう」全勝 → **19周**
  - 厳選3種目「ふつう」全勝 → **27周** ／ 「よわい」全勝 → **38周**
  - 四段フロア（1150pt）で0勝惨敗 → `-40pt → 0pt`（`floorProtected: true`, `tierIdx: 4` 完全維持）
  - ※設計意図（短期達成で飽きず、かつ理不尽すぎない目標）と極めて整合良好のため**数値調整不要**！
- **全5種目の物理定数**: 直近コミットでの物理定数変更は0件。実データ `ragdoll: 7 / bridge: 3 / ohajiki: 2`（母数まだ不足のため調整保留）。

---

## ③ 全5層セキュリティ＆プライバシー網羅監査・改善

### (3-A) 全利用サービス・クラウド＆公開面監査
- **Cloudflare Pages 本番HTTPヘッダー実測（`/` & `/en/`）**: `HTTP 200`, `HSTS max-age=31536000; includeSubDomains; preload`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()`, `COOP: same-origin-allow-popups`, `script-src` に `'unsafe-inline'`/`'unsafe-eval'` ゼロ（`'wasm-unsafe-eval'` のみ）✅
- **`/sw.js` & `/robots.txt`**: `Cache-Control: public, max-age=0, must-revalidate`, `HTTP 200` ✅
- **Cloudflare Workers 本番入口プローブ**: `GET /stats/popular` `200`（`X-Popular-Cache: HIT`）、`GET /.env` **`403`**、不正Origin `/ws`（正規WS Key付与）**`403`**、不正Origin `POST /stats/play` **`403`**、スキャナUA `sqlmap/1.7` **`403`**、正規Origin不正キー `{"game":"__proto__"}` **`400`** ✅
- **秘密情報・Share URL・裏アカウントID非露出**: `src/`, `public/`, `index.html`, `workers/`, `scripts/fetch_daily_analytics.mjs`, および `dist/` 全体で **0件（完全クリーン）** ✅

### (3-B〜E) 今回実施した追加防御強化＆点検結果
- **層B（Worker強化・`nightly/2027-01-02` コミット済）**: [workers/room-relay/src/index.js](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/workers/room-relay/src/index.js#L247) の `POST /stats/play` において、`request.text()` で本文をメモリ読み込みする前に `Content-Length > 512` を **`413 Payload Too Large`** で即拒否するガードを追加（※**本番Worker再デプロイは承認待ち**）。
- **層C（XSS・IndexedDB監査）**: `src/main.js` 新設領域（9600〜10500行：記念館・認定証）で `innerHTML` **0件**。実ブラウザへ SVG/https/script/img 注入ファジングを実施し全件遮断・無害化確認済。`scoop_album_store.js` の `db.close()` リーク防止追加済。
- **層D（実写プライバシー・シルエット保護）**: `getFighterDrawable()`（`src/cutout.js:2281`）が `isSilhouetteMasked` を最優先で `buildMysterySilhouetteCanvas()` へ分岐するため、認定証・決着スクープ3構図ともに素顔非残留を確認済。
- **層E（`npm.cmd audit --omit=dev` & CI）**: 既知6件（`tar`/`zod` via `@capacitor/cli`・`@imgly/background-removal`、ほか `glob`/`minimatch`/`@isaacs/nonrecursive-glob-match`）。いずれも **本番配信 `dist/` には非同梱**。破壊的 `--force` は未実行。`.github/workflows/ci.yml` は `permissions: contents: read` & `timeout-minutes: 15` 維持。

---

## ④ 革新技術のスカウト＆グローバルスキル自律習得

1. **Cloudflare DO SQLite WebSocket 無料枠の 20:1 換算＆上限数値（一次公式資料確認済）**: 100,000 req/日（受信WS 20msg＝1req換算・送信＆ping無料）、13,000 GB-s/日（Hibernation 0 GB-s）、5GB/アカウント・10GB/DO・8MB/行・WS最大受信32MiB → **`gamedev-engines-2d-3d` へ統合済**（リアルタイム種目の上限Hz設計の指針に！）。
2. **ブラウザゲーム「最初の3秒」＆「ソフトバウンス」低減4原則（実証マーケ知見）**: 冷たいSNS流入の60〜80%直帰＋10秒超滞留のソフトバウンスに対し、①即時ミュート動きループ、②初期チャンク軽量化、③ミュート初期明示、④最小操作プロンプト → **`gamedev-publish-marketing` へ統合済**（現在の `title→lobby` 改善に直結！）。
3. **継続観察**: **Rapier 2D (WASM) ネイティブ軟体/変形ボディ**（Dimforge公式に cloth/jelly/rope・スキニング対応の記載あり。npm最新パッケージAPIの一次実在確認後に将来検討）。

---

## ⑤ 追加の夜間定期監査（5-1〜5-6）

- **(5-1) 自動回帰テスト拡充**: [scripts/test_assets_and_docs.mjs](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/scripts/test_assets_and_docs.mjs) に **Test 33** 追加 → **126 PASS / 0 FAIL**。
- **(5-2) パフォーマンス＆容量監査（前日 2027-01-01 朝比）**:
  - `dist/`: 33.70 MB → **33.78 MB (295件)** ／ `public/`: 29.22 MB → **29.22 MB (274件)**
  - 初期JS (`index-*.js`): 321.78 kB (gzip 99.20 kB) → **363.43 kB (gzip 113.07 kB)**（**+41.65 kB / +13.87 kB gzip**：Phase 1-B/1-C 追加分。`gp_rank_store.js` の認定証Canvas描画部420〜751行を動的 `import()` 分離すると初期JSを大幅圧縮可能！）
  - CSS: 13,161行 / 344 `!important` → **13,772行 / 346 `!important`**（+611行 / +2 `!important`）
  - Viteビルド: **19.35s**（1,940モジュール）
- **(5-3) 遊び方ガイド／操作図解／規約／EN差分監査**: 旧名称・旧4コマ残存 **0件**、`gp_dan_rank`/`cust_titles_album` 収容済、EN `360px` 準備・認定証・称号モーダルすべて **`visibleJp: []`**。
- **(5-4) アプリ販売／ストア公開準備**: 夢現・itch.io公開済・厳格CSP/HSTS/2FA完了。Capacitor `android/`・`ios/` 生成は全機能完了後方針維持。
- **(5-5) デッドコード・未使用アセット棚卸し（削除コマンド実行0件）**: 旧 `fourkoma`/`4koma` 残存参照 **0件**。要削除候補なし。
- **(5-6) 次回夜間の新検証アイデア**:
  1. `match_finish` の翌日実測答え合わせ＆ライブ `ragdoll`（`#btn-launch-match` 使用）完走→`match_finish` 発火→スクープ記念館保存E2E
  2. `gp_rank_store.js` 認定証レンダラーの動的チャンク分離案（初期JS `363 kB → ~335 kB` 試算）
  3. タイトル画面「2秒で分かる動くプレビュー」軽量実装プロトタイプ検討
  4. オンライン待機室の `create → join_invite → matched → match_start` 離脱点チェック

---

## ⑥ 次の行動指針（P0 / P1 / P2）＆ 台帳更新・`main` 統合判断

- **P0（致命的）**: **0件**（完全クリーン）
- **P1（`nightly/2027-01-02` 修正済・`main` 統合推奨）**: EN全角 `???` 解消＆全5種目英語名統一（`visibleJp: []`）＋ Worker `POST /stats/play` `Content-Length` 413事前防御 ＋ Test 33 追加（**126 PASS**）
- **P2（修正済／次回検討）**: 修正済（`360px` 段位査定1行化・初期壊れアイコン防止・`onlineMatches` 重複解消・IDB `close()`）。次回検討（①タイトル動くプレビュー、②認定証レンダラー動的分離、③PC設定モーダル `sticky` フッター化）
- **`docs/KNOWLEDGE_BASE.md` 差分上書きマージ**: 完了済（旧 `v20.15〜v20.16` ログを [HISTORY_ARCHIVE.md](file:///c:/Users/%E9%87%91%E6%A0%84%E8%BC%9D/Desktop/%E3%82%B2%E3%83%BC%E3%83%A0%E9%96%8B%E7%99%BA/HUMAN_TOYBOX/docs/HISTORY_ARCHIVE.md) へ移送し最新5件＆数値・知見を統合・上限42KB以下厳守）。

---

## ご判断・決定いただきたい事項

1. **データ分析に基づく次アクション＆横長PV判定**: 横長PVは **🟡 まだ蓄積フェーズ（38/150人・12/50戦）** のため着手見送りのまま、①用意済み純実機動画6本（`ragdoll`＋まだ0回の `wallhole`/`findclone` 中心）のX/TikTok/Shorts日分け投稿開始、②itch.io＆X英語投稿で直接 `/en/` リンクを試す、③タイトル画面「2秒で分かる動くプレビュー」検討、で進めてよろしいでしょうか？
2. **`nightly/2027-01-02` の `main` 統合＆本番反映可否**: EN統一＆半角 `???`・360px査定1行化・初期アバター壊れアイコン防止・`onlineMatches` 重複解消・IDB `close()`・Worker `Content-Length` 413防御（Test 33・**126 PASS**）を **`main` へマージ＆プッシュ（＋`verify:deploy` 検証）** してよろしいでしょうか？
3. **Cloudflare Worker 本番再デプロイ承認**: `workers/room-relay/src/index.js`（`POST /stats/play` `Content-Length > 512` 事前413拒否）を含め、**Worker本番再デプロイ（`wrangler deploy`）** も実施してよろしいでしょうか？
