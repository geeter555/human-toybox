# HUMAN TOYBOX 永続ナレッジ台帳（KNOWLEDGE_BASE）

> **目的**: 日々の開発作業および毎朝3:00の夜間定時作業（`human-toybox-nightly-qa`）が、同じ調査・同じデバッグ・既解決提案を繰り返さず、常に最新の到達点と過去の教訓を1回で把握するためのマスター台帳。進行中の開発・SNS全体スケジュールは [ROADMAP.md](ROADMAP.md) で管理（マイルストーン完了時に `[x]` 更新）。
> **過去履歴の保管先**: 完了済みの詳細な時系列ログ（v14.0〜v20.14 計53件）はすべて [HISTORY_ARCHIVE.md](HISTORY_ARCHIVE.md) に無欠損保管済み。通常は本ファイルのみを読み、過去の細かい経緯が必要な時だけ `HISTORY_ARCHIVE.md` を参照する。
>
> **運用ルール（必須・肥大化永久防止）**:
> 1. **作業開始前**: 必ず `AGENTS.md` と本ファイル（および直近1件の `reports/daily/`）を確認する。
> 2. **検証は省略しない（重複調査のみ省く）**: 自動回帰テスト（`npm run build`）、セキュリティ回帰チェック、および全画面・全ゲームのデバッグ検証は毎回必ず実行し、「既知原因のゼロからの再調査」と「既提案の再掲」のみ省く。
> 3. **単純追記禁止・差分上書きマージ＆自動ローテーション義務（上限 42KB 厳守・テスト監視）**:
>    - 作業完了時は指示がなくても **(A) 新知見**、**(B) 実際にコミットした新仕様・方針**、**(C) ユーザーの判断軸・ビジョンの更新** を自発的に反映する。
>    - **必ず既存記述との差分を確認して「古い数値・完了済み予定・旧仕様」を最新状態へ上書きマージ（統合）すること。** 末尾に長文ログをダラダラ追記し続けることは厳禁。
>    - セクション5（直近ログ）は **最新5件以内（各2〜3行要約）** のみ保持し、古い項目は [HISTORY_ARCHIVE.md](HISTORY_ARCHIVE.md) へ移送して本ファイルを常時 **35KB目安（上限42KB・1回読込サイズ）** に保つこと。

---

## 0. ユーザーの実現したいビジョン・心構え・判断軸

### 実現したいビジョン
- **コアコンセプト**: 実写の全身ポーズ写真（＋髪の毛込み首上変顔・格ゲー6技ポーズ）がそのまま物理演算で暴れる、明るくポップな昼バラエティ風2Dパーティバカゲー **『HUMAN TOYBOX（ヒューマントイボックス）』**。
- **到達目標**: 将来の**売り切りアプリ／Steam完全版販売**を見据えた商用リッチ品質（統一感のあるビジュアル・爽快な手触り・初見でも迷わない直感的操作・ストレスゼロのUI・堅牢なセキュリティ）。
- **世界展開ロードマップ**:
  - **Step 1（完了済）**: クライアント完結AI NSFWブロック・初回シルエット保護デフォルトON・日英2言語＆静的 `/en/` 英語エントリ・Cloudflare Workers + SQLite DO 4桁ルームオンライン対戦（ホスト専権）。
  - **Step 2（現在進行中）**: Web無料公開・Cookieレス2層アクセス解析（Cloudflare Web Analytics + Umami Cloud）・SNS（`@geeteru_games`）＆15秒ショート動画による認知拡大・配信者導線・早期収益化準備。
  - **Step 3（次期大型展開）**: 大型アップデート第1弾（①**カオスモード追加**、②**各ゲーム 追加ステージ／追加ルール**、③**新ゲーム追加：目玉候補「顔面福笑い」** 等）＆ Capacitor 7 モバイル／Steam有料完全版展開。

### 心構え・性格の癖・フィードバック傾向（提案・実装時の羅針盤）
- **根拠と論理の3層切り分け＋2手3手先思考**: 迎合や推測を嫌い、常に **「①公式規約・実データの確定事実」「②実証研究・セキュリティ実務・UX理論に基づく根拠」「③まだ検証が必要な仮説」** の3層に切り分けて正直に提示することを好む。変更時は波及先を2手3手先まで先読みして一括整合させる。
- **直感的な視認性と「キャラ主役」の自然さ・中立性**: 派手すぎてキャラが隠れる演出、くどい説明文、不要な装飾（点線や片側色太線）を嫌う。また表のUIで「配信者・視聴者」を押し出しすぎると一般ユーザーに媚びた印象になるため、**表UIは「友達と遊ぶ」中立で自然な表現に統一**し、配信者向け安全設計は「？」ヘルプ・規約・外部広報で伝える。
- **操作の迷い・誤爆・理不尽さの徹底排除**: 初見殺し（壁うら障害物等）、操作誤爆（ドラッグ時の誤ジャンプ、右クリック誤爆等）、閲覧画面へのボタン密集やタブ切替の煩わしさを嫌う。**閲覧（デッキ）と編集（モーダル＋ドラフト保存＆「元に戻す」）を明確に分離した1本道UX**を好む。また「〜はどう？」という相談の裏にある本質目的（制約を増やすことではなく「どの撮り方でも高精度に動くこと」）を汲み取って応えること。
- **ビジュアル即断＆一気通貫スピード**: 見た目・レイアウト・設定案内は必ず高解像度目視確認済みのビジュアル図解（動きはGIF、設定迷いは赤枠矢印スクショ）で提示し、決まったらテスト〜本番デプロイ検証まで一気通貫で進める。
- **堅実なリスク・コスト・アカウント分離管理**: 意図しない従量課金、無断ファイル削除、未検証の「反映済み」報告を厳格に避ける。アカウントも **「裏の金庫（開発・インフラ・Ultra課金：`geeter555yon`、外へ一切非露出）」と「表の窓口（SNS・広報：`geeteru.games` / `geeteru-games.workers.dev`）」の2アカウント権限分離** を維持する。左サイドバーの不要な夜間チャットも開始時に自動アーカイブして清潔に保つ。

---

## 1. ユーザーフィードバックから確立した永久行動原則

1. **視覚的改修のビジュアル提示＆高解像度目視QA（【個別指示】）**: 技・エフェクト・UI・ステージ・キャラ等の視覚改修や画面案内時は必ず画像／GIFを生成し、自身で `read_file`（`MediaResolution: "high"`）目視検証（重なり・文字化け・座標ズレ0件確認）を行ってから提示する。
2. **推測禁止・1次根拠優先**: 物理式・回転符号・CSS詳細度・CSP要件・外部仕様は推測せず、実コード・数式・DOM実測（`getBoundingClientRect` / `getClientRects` / `scrollWidth`）・本番HTTPヘッダー実測で裏付ける。
3. **2手3手先思考＆波及範囲の一括改修**: 1箇所の変更に対し、関連ルール・角度刻み・コンボ上限・ガイドSVG図解・英語i18n・CSP・回帰テスト期待値まで一括整合させる。
4. **人間工学操作性＆360px極狭幅1行基準**: スマホ片手（親指可動域・利き手切替）とPC（マウス／キーボード同一溜め条件）を両立し、2列ボタンやルールボタンは **390pxだけでなく必ず360px幅（JA/EN双方）で改行・はみ出しゼロ** を実測する。
5. **スッキリ高密度UI＆ドラフト安全編集**: 画面上の長文説明はすべて「？」文脈ヘルプ（全13画面/主要モーダル100%網羅）へ集約し、単発アクションボタンには絶対 `active-tool` を付けない。設定・デッキ編集はキャンセル復元／ドラフト保存＋ゲーム内確認モーダルを標準とする。
6. **連続操作・イレギュラー遷移＆5層セキュリティ自律検証**: 正常系だけでなく複合連続操作（設定変更→キャンセル、複数キャラ編集→復元、開始演出中の離脱、2端末オンライン入退室、コールドスタート）および外部攻撃ベクター（不正Origin・XSS・不正JSON/画像・素顔残留・カメラ解放漏れ）を実機・ファジングで検証する。
7. **報告末尾での明確な意思決定の投げかけ**: レポートや調査報告の最後は、ユーザーが短い一言で即断できる番号付きの選択肢・承認確認で締める。
8. **長大チャットの自律引き継ぎ＆旧会話自動アーカイブ**: 会話が長くなった（`<CONTEXT_SUMMARY>` 発生後や約15往復超の区切り）と判断したら、新知見を本台帳と `ROADMAP.md` へ保存したうえで「次のチャットに移して対応します」と伝え、`ConversationService/CreateConversation`（同一 `projectId`）で新チャットを自動作成して移行し、旧会話には `tags: ["handed-off"]`（または `[引継済]`）を付与して翌朝3:00の自動アーカイブ対象にする（ピン・スター付き会話は永久保護）。

---

## 2. 発覚した技術的落とし穴＆永久再発防止パターン集（K-01 〜 K-34）

| # | 領域 | 発覚した原因パターン | 永久再発防止ルール |
|---|---|---|---|
| K-01 | CSS横スクロール | Grid子要素の既定 `min-width: auto` で内側 `overflow-x: auto` が効かず親ごと膨張 | 親Gridアイテムに `min-width: 0; max-width: 100%; overflow: hidden;` を付与し10体以上で実測 |
| K-02 | タワーカメラ | 投下直後の落下中キャラが頂上計算に混入しカメラが上下ブレ | カメラ・全体ズーム基準は着地済み頂上のみの `getSettledTopTowerY()` を使用 |
| K-03 | Canvas回転符号 | Canvas（`+y`下）とワールド（`+h`上）のY軸反転で傾き判定が逆転 | `+a`＝右傾き統一。Local→World `wx=x+lx*c+lh*s, wh=h-lx*s+lh*c` を厳守 |
| K-04 | 斜めゲート床クリップ | 回転矩形の頂点を個別床クランプすると台形に歪む | 左右斜め辺と `h=0` の厳密交点 `lh=(lx*s-ch)/c` で半平面クリップし底辺オープン描画 |
| K-05 | タップvsドラッグ分離 | 画面タップジャンプと横ドラッグ併用で誤ジャンプ発生 | ①10px閾値 ②`hasDragged`ラッチ ③累積距離 ④230ms短押し ⑤上部HUD除外 ⑥`touchcancel` ⑦タッチ後420ms合成マウス除外の7重ガード |
| K-06 | 多段ヒット演出 | ヒット倍増でパーティクルがキャラを隠しコンボ上限9で停止 | 総威力一致配分＋コンボ上限99＋小粒スパークで変顔露出＋毎ヒット技ポーズ切替 |
| K-07 | 髪の毛込み首上変顔 | 全身別画像差替は当たり判定が変わり、楕円顔だけ切抜は髪が欠けバストアップで天井誤認・半径上限切れが起きた | `portraitMode`（シルエット推定無効・半径上限460px・3段AI `FaceDetector`+`Pose`+`FaceLandmarker` 478点）＋人物セグメントで髪・頭頂を丸ごと残し顎下のみフェザー切断、元頭部を首上クリアして回転合成。自動切抜／手動編集の2択モーダルも提供 |
| K-08 | AI生成キャラ透過 | 白背景除去は白服・白靴が欠損し床影も残る | 純 `#00FF00` グリーンバック生成＋HSVスピル除去＋暗色チェッカー目視確認 |
| K-09 | 壁うら障害物視認性 | 複合コンボで手前の壁が後ろのポール・サメを隠し初見殺し | 後ろに未解決障害物がある壁のみ本体半透過（`0.60〜0.68`）・穴白フチ不透明 `1.0` |
| K-10 | PWAキャッシュ＆配信 | 静的画像差替時にスマホPWA旧キャッシュが残留 | `sw.js` 非ハッシュ静的資産（`/privacy_lang.js` 含む）は Network-First＋ビルド自動採番維持、プッシュ後は `verify:deploy` ＆差替資産バイト一致確認 |
| K-11 | Canvas文字トゲ | `lineJoin='miter'` 既定だとポップ太字の鋭角から黒トゲ発生 | 全5ゲームの `ctx` / `overlayCtx` 毎フレーム冒頭に `lineJoin='round'; lineCap='round'; miterLimit=2;`（Test 6監視） |
| K-12 | Windows検証環境 | PS 5.1は `&&` 不可、Anaconda OpenSSL/Pillowは `Library\bin` PATH必須、Chrome CDP・Conda `libarchive`・ONNXは日本語プロファイルパスで失敗/遅延 | PSは `;`＋`$LASTEXITCODE`（`.cmd`/`.exe`直接起動）、`Anaconda3\Library\bin` 追加、Chrome一時プロファイル・`CONDA_PKGS_DIRS`・`rembg` 環境（`C:\Users\Public\tools\rembg_py311` / `U2NET_HOME`）は純ASCIIパスを使用 |
| K-13 | 顔モザイク再焼き込み | モザイク済ボディへ後から生変顔を合成すると顔隠しが外れる | `censorMeta` を永続化し、変顔・技ポーズ合成時は `bakeFaceCensorToNewCanvas` で自動再焼き込み（素顔非残留） |
| K-14 | CSS詳細度＆スティッキー幅 | ①同詳細度後勝ち／`@media` 詳細度負け、②負マージンヘッダーに親 `> * { max-width:100% }` が当たり右端が欠ける、③`01_core` の `!important` がスマホ縮小を打消す | ①ベースと `@media` を同一高詳細度で揃え3解像度実測、②負マージンヘッダーに `max-width:none; width:auto;` 明示、③新規CSSで不要な `!important` 乱用禁止 |
| K-15 | 未定義関数＆マスク残留 | ①未定義ローダーが `try/catch` に飲まれ静か死、②詳細編集スタジオで直前キャラの `currentMaskObj`/元画像が残留 | ①画像ロードは `createObjectURL`+`decode()`+`finally revoke`、②全編集エントリ冒頭で `currentMaskObj=null` と対象元キャンバス初期化を徹底 |
| K-16 | 頭上名前ラベル重なり | 狭幅320px・横844x390でキャラ接近時に頭上名バッジが重なる | `computeFighterLabelLayout()` で三角マーカーは頭上固定のままラベルのみ左右シフト＋Y段差分離＋端クランプ |
| K-17 | 右クリック＆キー公平性 | ①右クリック回転で `mousedown(button=2)` が誤ジャンプ発火、②GAME 03キーボード即出しキーが260ms溜めをバイパス | ①ポインタ開始先頭に `if (e.button !== undefined && e.button !== 0) return;`、②GAME 03はスマホ・マウス・キーボード全端末で同一260ms長押し溜め状態機械を共有 |
| K-18 | おはじきSPEEDバランス | 低すぎる空気抵抗 `0.0142` で被弾・自爆滑り落ちが多発し軽量で運動量負け | 通常/石床 `baseDrag` 下限 `0.0172`＋`SPEED`限定運動エネルギー還元（`0.62/0.52`）・SP加算+3で4タイプ勝率42〜58%黄金バランス維持 |
| K-19 | VS遷移バナー横並び | 狭幅 `@media` で `.blt-vs-strip` を `column` にすると標準スマホ全体で縦積み崩れ | 全解像度 `flex-direction: row; flex-wrap: nowrap;` 維持のまま縮小収容（Test 9監視） |
| K-20 | コールドスタート保護 | 初回プリセット生成完了前に準備画面・試合開始へ進むと `undefined.stats` 例外 | `renderGamePrepScreen()` と `startModeOrGP()` 双方で `!f1 \|\| !f2` を安全ガードし1×1透過SVG待機（K-27統合・Test 21監視） |
| K-21 | おはじきターン＆多段＆BANK | ①重複タイマー等でターン飛び（**ラウンド切替は自爆含め常に「負けた側 `seq.fallenLabel` 先攻」が確定仕様**）、②低速カスり多段ヒット、③軌道予測と実物理のズレ | ①同一R内は `enterTurn()`＋`turnSeqId`＋22pxキャンセル＋420msタッチ分離、次Rは `seq.fallenLabel` 先攻固定（Test 35）、②1撃目デッドゾーン＆2撃目 `relSpd>=4.5`+320ms、③ピンボールBANK再加速・壁破壊・穴落下2バウンド予測を実物理と1:1同期（Test 36/37） |
| K-22 | Web Audio BGM＆SE二重鳴り | ①全7曲PCM常駐で約159MB RAM消費、②HTML `<audio>`→Web Audio途中切替で冒頭「ブツッ」音、③`attachSpringButtons` と `click` 側の `playSE` 二重発火 | ①シームレスループキャッシュはLRU上限3曲＋`!bgmPausedByBackground` 確認、②Web Audio単独起動＋準備画面先読み＋25msフェード（途中乗っ取り禁止・Test 16）、③独自SEボタンは `SELF_SE_BTN_IDS` 登録 |
| K-24 | 2層解析と日次自動収集 | ①Workers無料枠で全PV収集するとバズ時停止、②Umami v3共有APIは `x-umami-share-token` 単体だと `401` | ①全体PVは Cloudflare Web Analytics、10ファネルは Umami Cloud（PII遮断・localhost抑止・Test 19）へ分離、②日次収集 `scripts/fetch_daily_analytics.mjs` は `.env.local` の `UMAMI_READONLY_SHARE_URL`（Git非露出）＋`x-umami-share-context` Base64併用で一括取得（Test 27） |
| K-25 | 実機WebGL動画自動生成 | ①コイントス直列ロック未完走だと物理停止、②実時間スクショだと2〜6fps化・ループ内新規配列との参照比較で`mouseup`不発、③FFmpeg `amix` 既定 `normalize=1` で音量 `1/N` 減衰 | ①`#prep-deck-grid`4体読込＆`in-battle-mode`遷移＆コイントス完走を確認、②バトル開始後は仮想クロック24fps均等ステップ（ドラッグ配列はループ外＋添字管理）＋SE `AudioBufferSourceNode.start` URL記録、③FFmpegは `amix=...:normalize=0,alimiter=limit=0.84` + `loudnorm=I=-14:TP=-1.5:LRA=11` 指定 |
| K-26 | 日英i18n＆静的 `/en/` SEO | ①日本語正規表現から全角句読点 `）。` 漏れ、②`.has-ctx-help > h3` 右余白不足・横画面スタンプ金枠被り、③`/en/` の `meta refresh` はGoogleインデックス除外リスク | ①正規表現に `\u3000-\u303f\uff00-\uffef` 包含＆動的文言 `t(ja,en)` 徹底、②見出し右余白確保＆横画面スタンプ `2×2` 化、③`vite.config.js` ビルド時にインラインJS無しの完全静的英語版 `dist/en/index.html`（`data-force-lang="en"`）を自動生成（K-27解決・Test 22） |
| K-28 | Cloudflare厳格CSP＆Worker防御＆裏ID非露出 | ①Pages既定はHSTS/CSP/`X-Frame-Options`/`Permissions-Policy` 未返却＆PixiJS v8が `new Function` を4箇所使用、②Worker `/ws` の `Origin` 未検証で外部タダ乗り・DoS可能、③本番 `?relay=` 上書きで実写キャラ外部送信リスク、④旧 `geeter555yon.workers.dev` で裏ID露出 | ①`import 'pixi.js/unsafe-eval'`＋全HTMLインライン実行JS/`on*=` ゼロ化（`privacy_lang.js` 分離）により `public/_headers` で `unsafe-inline`/`unsafe-eval` ゼロの厳格CSP・HSTS・`X-Frame-Options:DENY`・`Permissions-Policy:camera=(self)` 配信、②Worker入口（DO起動前）で `Origin` ホワイトリスト（Pages＋`html-classic.itch.zone`/`html.itch.zone`）・機密パス/スキャナUA `403`・同一IP接続レート制限 `429` 実装、③`?relay=` は `localhost` 限定、④通信先を `geeteru-games.workers.dev` へ統一し公開資産への `geeter555` 混入をTest 23で永久禁止 |
| K-29 | 切り抜きライブ白フチ二重像 | `renderLiveBorderBackdrop` が保存用 `normalizeBounds:true`（小画像自動拡大）を呼び未正規化画像と大小二重重なり | `addHighResStickerBorder` に `normalizeBounds` 引数を設けライブプレビュー時は `{ normalizeBounds: false }` で1:1一致化（Test 11） |
| K-30 | 単発ボタン `active-tool` 禁止 | 単発アクションボタンに `active-tool` が付くと押す前から常時黄色ハイライトされる | `active-tool` は選択中トグル・ラジオ状態のみ許可し単発ボタン付与をTest 12で即FAIL検知 |
| K-31 | IndexedDB非同期保存＆満杯入替 | ①モーダル閉じ前に `await saveDeck` すると数百ms固まる、②16体満杯時の `deck.pop()` 無警告削除 | ①軽量更新はメモリ反映→即モーダル閉じ→裏で非同期 `saveDeck`、②満杯時は全3導線とも `#deck-replace-modal` で入替対象を選択させる |
| K-32 | 軽量TF.jsローカルNSFW | Base64重み同梱 `nsfwjs` はビルド時間5倍＆42MB肥大化、単体 `tfjs-core` は `tensor.toFloat()` 未登録、VTuber透過PNGはアニメ肌過検出 | 純バイナリ重み `/assets/models/nsfw/` 動的ロード＋関数形式 `tf.cast/tf.div` 使用＋透過率15%以上の透過PNGのみ `Hentai` 閾値 `0.88` 緩和（`Porn 0.72` 厳格維持・全6画像入口適用・Test 15） |
| K-33 | オンラインホスト専権＆非停止 | 先押し開始や設定開時ローカル一時停止はデシンク・荒らし原因 | Worker/クライアント双方でホスト専権（`start_match`/`sync_lobby_state`）・ゲスト閲覧ロック＆`準備OK!`トグル、オンライン試合中は設定/ヘルプを開いても非停止、中止は「ホスト＝全員準備戻し／ゲスト＝ルーム退出→ホスト待機室復帰」に統一（Test 20） |
| K-34 | 極狭360px 2列ボタン改行 | 390pxで1行の9文字ボタン（「写真ファイルを選択」等）が360px端末で2行崩れ | 2列ボタン・準備ルールボタンは `white-space: nowrap`＋`clamp()` を適用し、必ず360px幅（JA/EN）で `getClientRects().length === 1` を確認 |

---

## 3. 解決済み・現行到達点スナップショット（2027-01-02 夜間6回目QA基準）

- **自動回帰テスト**: **126 PASS / 0 FAIL**（`ohajiki`: 37 / `tower`: 9 / `ragdoll`: 37 / `wallhole+findclone`: 10 / `assets+docs`: 33 — Test 33 夜間6回目EN種目名＆半角`???`統一・`onlineMatches`重複解消・IDB `close()`・Worker `Content-Length`防御・初期アバター壊れアイコン防止追加）
- **基盤・パフォーマンス・SEO・セキュリティ（完了済）**:
  - **ビルド＆容量**: Vite 6 ゲーム別 `manualChunks` 分割済（`index.js` 363.43 kB / gzip 113.07 kB・`share-collage` / `guide-bundle` / `vendor-nsfw` / `vendor-peer` 動的分離・循環警告0 ※認定証Canvasレンダラーの追加分離余地あり）、`dist/` 33.78 MB（295件）・`public/` 29.22 MB（274件）、CSS 5モジュール分割（13,772行 / `!important` 346件）。
  - **モード構成＆人気No.1実プレイ数自動連動**: 同端末オフライン2Pおよび旧4コマ機能は完全廃止・整理済。「**1人プレイ（CPU戦）**」＋「**オンライン対戦（4桁ルーム・Cloudflare Workers + SQLite DO `wss://human-toybox-relay.geeteru-games.workers.dev/ws`・待機0 GB-s・ホスト専権）**」の2本柱構成。ロビーの **`🔰 迷ったらコレ！（人気No.1）`** バッジは Worker SQLite DO集計＋1時間エッジキャッシュ（`GET /stats/popular` / `POST /stats/play`）と自動連動（通算50試合到達までは初期値 `GAME 02 ぐらぐらバランスタワー` 優先、以後1位種目へ自動追従）。
  - **決着瞬間1枚シェア画像（`src/result_collage.js`・`#result-collage-modal`）＆ 決着スクープ記念館（`src/scoop_album_store.js`・`#scoop-album-modal`）**: 3構図（①本物新聞フォント『東トイスポ 号外』、②王者バンザイ表彰台＆敗者クレーター犬神家逆さ埋まり＋地中透視KO顔カメラ、③ゴールデン特番バラエティ）をワンタップ切替・見出し変更・保存・共有・X投稿可能。さらに独立 IndexedDB（`HumanToyboxScoopAlbum_DB`・最大24枚無警告削除なし・ラスターbase64限定・重複防止・全 `textContent` 描画・インライン2段階削除）のマイアルバムへ保存し、カスタマイズメニュー5枚目／スクープモーダルからいつでも見返し・再保存・共有・X投稿可能（Test 31）。
  - **多言語・SEO・解析・SNS**: 日英完全バイリンガル（`src/i18n.js`・WeakMap無劣化切替）、リダイレクト無し静的英語版 `dist/en/index.html`＆英語OGP `ogp_en.jpg`、`robots.txt` / `sitemap.xml` / 日英 `VideoGame` JSON-LD / Search Console認証、公式X・YouTube（`@geeteru_games`）ゲーム内導線（タイトル下部＆設定モーダル・バトル中誤タップ防止非表示）、フリーゲーム夢現＆itch.io公開済、Cookieレス2層解析（Cloudflare Web Analytics + Umami Cloud Free）。
  - **セキュリティ＆安心機能**: 2段階スマート利用規約同意（タイトル1行注記＋初回画像追加／初回オンライン突入時のみ1回確認 `#terms-consent-modal`・0秒初期プレイ非阻害）、クライアント内AI NSFWブロック（全6入口）、初回シルエット保護デフォルトON、顔モザイク焼き込み保護（`censorMeta` 維持）、日英規約・収益化歓迎配信ガイドライン（`privacy.html`）、Cloudflare Pages `public/_headers`（`unsafe-inline`/`unsafe-eval` ゼロ厳格CSP・HSTS・`X-Frame-Options:DENY`・カメラ権限保護）、Worker入口WAF/Origin/IPレート制限、Cloudflare 2FA（セキュリティキー）＆無料エラー通知2件（DDoS・Pages失敗）有効化済。
- **全5種目の現行到達点（全種目 PixiJS v8 ＆ 昼バラエティ2D表現統一済）**:
  - **GAME 01 おはじきスマッシュ**: 2ゾーン中引きカーブ＆溜めスクワッシュ、ピンボール `BANK HIT!` 再加速、反射対象ハイライト＆壁破壊/穴落下/2バウンド完全予測、ステージ別フィニッシュズーム（詐欺ズーム0件）、サドンデス20ターン、次R負けた側先攻、4タイプ勝率42〜58%バランス達成。
  - **GAME 02 ぐらぐらバランスタワー**: 正式名称改名統一済、着地済み基準全体カメラ固定（高層15体ブレゼロ）、完全独立ランダム選出（オンラインシード同期）、マウス右クリック/ホイール/`W・S` 15°回転。
  - **GAME 03 ぼこすかタイマンバトル**: スト6準拠三すくみ、全端末共通260ms長押し溜め統一、ガード自然回復＆ガブレピヨリ、受身TECH!、SPEED SP 8連打、WEIGHT調整による4タイプ勝率43〜55%達成。
  - **GAME 04 ドキドキしょうがいパニック**: 45°刻み統一＆床貫通斜めゲート、7重ガード画面タップジャンプ＋120ms先行入力、PCワイド2分割／スマホ利き手切替ドック、後ろ障害物透け壁、完全ランダムミックス（500ウェーブ違反0件）、左横透過スタンプ統一。
  - **GAME 05 ぞろぞろニセモノかくれんぼ**: 正式名称改名統一済、昼クイズスタジオ＋中央TARGETモニター、2.5秒お題ポップ、お手つき1.0秒フリーズ、大判キャラ（124px）＋`19+3R(上限34)` 群衆＋決定論分散配置、変装小物（顔傾き追従）・白黒/金・別キャラ・半透明おばけ、ロスター自由選出＆重複なし出題。
- **キャラ作成・デッキ・遊び方ガイド（完了済）**:
  - 初期プリセット4体（`STARTER_PHOTO_VERSION = 7`・6技ポーズ・変顔・正規化 `faceBox` 完備）、能力値順（POWER→WEIGHT→SPEED→ROLL）全画面統一、3段ハイブリッドAI顔検出（478点3Dメッシュ傾き対応）、作成画面上から1本道枠内展開フロー、ユーモア自動命名、デッキドラフト保存＆16体満杯入替モーダル、3段階ドリルダウン「遊び方ガイド」（全12カテゴリ・34トピック：称号40種・記念館24枚・H-1段位認定＆認定証網羅）＆全15種コールアウト操作図解SVG＆全17箇所「？」文脈ヘルプ（新設4モーダル含む最前面重なり制御・日英完全翻訳済）100%網羅。

---

## 4. 次期チェック・進化用バックログ（夜間巡回・今後の開発優先領域）

0. **夜間・日次アクセス解析＆グロース診断レポート（毎朝3:00最優先マスト報告）**:
   - 毎晩 `node scripts/fetch_daily_analytics.mjs --record`（`.env.local` の閲覧専用URL＋Worker `/stats/popular`、履歴は `.gitignore` 済 `reports/analytics/daily_snapshots.jsonl`）を実行し、3点サマリを朝レポート冒頭で報告する。
   - **最新実測（2027-01-02 03:00 JST）**: 24h **10人 / 17PV**（滞在21秒・前日比-11人/-5PV）、7d **38人 / 46PV**（前日28→**+10人** / `t.co:3`/`bing.com:2`・US:23/JP:12・WebView 4件・`/`38件）、`title_view:45→lobby_enter:7 (15.6%、24hは33.3%へ急改善！)`→`match_start:11 (24h:5)→match_finish:6 (24h:0・完走率54.5%)`、`online_room_action:2 (create:1/join_invite:1)`＆`result_share:1 (modal_line_room:1)`初記録！、`cutout_open:0`継続、Worker累積 **12 / 50試合**（`ragdoll:7 / bridge:3 / ohajiki:2`、`reportGamePlayForPopularity` は開始時発火のため`match_start`と整合確認済）、横長PVシグナル **🟡 蓄積中**。
1. **大型アップデート第1弾＆Step 2〜3展開（ユーザー確定構想）**:
   - ① **1人プレイ継続・やり込み3軸（Phase 1 全項目完了済）**：(1) **「称号コレクション」**（全40種・レア度4段階・隠し6種・待機室＆スクープ反映）、(2) **H-1グランプリ段位認定（1人専用やり込み）**（`src/gp_rank_store.js` 累積pt初段〜皆伝・試合内容査定・四段以上敗北減点＆降段ゼロ保護・1280×720認定証Canvas＆称号4種連動）、(3) **決着スクープ記念館（マイアルバム）**（独立IndexedDB最大24枚）。
   - ② **新ゲーム・追加ルール＆商用展開（ユーザー確定方針）**：目玉候補「**顔面福笑い**」（MediaPipe FaceLandmarker 目・眉・鼻・口自動切抜＋目隠し/揺れ/妨害＋AI採点＆シェアカード）、**カオスモード（ロック報酬にせず全ユーザー最初からデフォルトで遊べる仕様で大型アプデ投入）**＆**各ゲーム追加ステージ／追加ルール**（おはじきステージテーマ選択等）、商用リッチ素材刷新、複数人勝ち抜き乱入ルーム・レート戦検討、Capacitor 7 アプリ＆Steam有料完全版展開。
2. **夜間・全利用サイト／クラウド基盤／ゲーム内設計 5層セキュリティ継続監査＆自律改善（必須定期項目）**:
   - 毎晩未検証ベクターを深掘りし、コード側で塞げる穴は `nightly/YYYY-MM-DD` へ修正＋回帰テスト化する：
     - **層A（外部サービス・公開面）**: Pages/Workers本番ヘッダー・CSP・WAF遮断・無料枠効率・GitHub/CI・Umami・Search Console・CDN・秘密情報/裏ID（`geeter555`）非露出の常時検証。
     - **層B（オンライン通信耐性）**: WebSocket/P2P への不正型・巨大データ・`NaN`/`Infinity`・`__proto__` 汚染・ロール偽装・ルーム総当たりファジング監査。
     - **層C（ゲーム内DOM/XSS・外部JSON輸入）**: 名前・セリフ・URLクエリ・キャラパックJSON読込（`parsePackFileToFighters`）での `innerHTML` XSS・不正スキーム・超高解像度爆弾画像の防御監査。
     - **層D（実写プライバシー・権限解放）**: 顔モザイク焼き込み後の素顔データ完全非残留、NSFW全入口バイパス不可、カメラ `MediaStreamTrack.stop()` 全経路解放、Umami PII遮断の検証。
     - **層E（サプライチェーン・CI）**: `npm audit --omit=dev`、外部CDN/WASMバージョン固定、`.github/workflows/ci.yml` 最小 `permissions` 点検。
3. **夜間・革新技術スカウト＆グローバルスキル自律習得（重複仕入れ防止インデックス）**:
   - **習得済ベースライン（全83項目＋Design Dictionary厳選統合・再登録禁止）**: `japanese-global-rules`（全プロジェクト共通日本語応答ルール）＋ `gamedev-toolkit` 全8スキル（`gamedev-skills` / OpenAI `game-studio` / Sprite Fusion / Agent Sprite Forge / Humanoit / Bob / Mapsynth / gokayfem / Dotta / FlyAroundBKK / Blender MCP / インディー20サイト＋`visual-direction-prompt-recipes.md`＋**Steam Next Fest 2025-2026実測WL/転換ベンチマーク・Cloudflare DO Hibernation横断 `ws.serializeAttachment()`＆無料枠20:1 WS換算上限（100k req/日・13k GB-s・32MiB WS）・MediaPipe FaceLandmarker 478点+52種ARKit Blendshapes平滑化・ブラウザゲーム最初の3秒＆ソフトバウンス低減4原則**）＋ `ai-video-studio` 全4スキル（Rea Video / Popost / Cinecode / Explainer Video / Papercraft / Manim / Claude Animation / Shorts Studio / Line Art / Remotion / HyperFrames / ComfyUI / Voicebox / Kokoro / faster-whisper / ACE-Step / Scarlet / NeonClipping / FFmpeg `-14 LUFS`）＋ `ui-design-studio`（`anti-slop-ui-design`: Google Labs `DESIGN.md` / `taste-skill` / `ui-ux-pro-max` / `leonardo` / `lucide`＋光学中央揃え/カーニング/数字単位比/ズレ監査＆別ジャンルSIL OFL拡張F〜I ※`111`縁取り解除罠・Mac専用`Hiragino`は除外）＋ 開発PC独立Python 3.11 `rembg` 透過バッチ（`scripts/rembg_cutout.mjs`）※React系UI集および公式プラグインも評価・仕分け済。
   - **今後の開拓領域**: WebGPU/TSL・軽量WASM物理（Rapier・軟体変形）、0円ローカルWebAI（WebNN/表情/音声ジェスチャー遊び）、Workers+DOロールバック/多人数ネットコード、Capacitor/Steam販売＆ウィッシュリスト実証知見、新興公開 Agent Skills。

---

## 5. 直近アップデート要約ログ（最新5件のみ保持・過去58件は `HISTORY_ARCHIVE.md` 参照）

- **2026-12-31（v20.17：`DESIGN.md` 策定・`rembg` ローカル透過パイプライン構築・`ui-design-studio` グローバル導入）**: Google Labs形式 `DESIGN.md`（昼バラエティUI数値トークン23参照＋SaaS平板化禁止規定・Test 24監視）をルート策定。Anaconda干渉ゼロの独立Python 3.11 `rembg` 環境＋透過率自動計測バッチ `scripts/rembg_cutout.mjs` を整備し、`ui-design-studio` を有効化。
- **2026-12-31〜2027-01-01（Phase 1-A『称号コレクション v2』・英語OGP最新化・GP標準ルール固定）**: ①`ogp_en.jpg` 旧表記を `Solo CPU & 4-Digit Room Online!` へ刷新（`?v=2`・SHA256一致確認済）、②`src/titles_store.js` 全36称号（絵文字アイコン全廃・4段階レア度 `bronze/silver/gold/legend`・隠し称号6種・全5種目実データ連動）＆`#titles-modal`（待機室名札＆スクープ3構図レア度連動・Test 28）、③H-1グランプリ準備画面から `#ohajiki-rule-picker` を除去し `GP_STANDARD_RULES` で全種目標準固定（個別設定非破壊・Test 29・122 PASS）。
- **2027-01-01（夜間5回目QA→`main`統合＆本番Pages/Worker反映済）**: ①初の日次解析（7d 28人/`title→lobby 6.7%`/`完走率100%`/Worker `6/50`、`ragdoll:5`最多）、②SVG XSS・外部画像遮断・`stats/hull`無害化・パック32MB/16体DoS防御・`censorMeta`保持・全5種目`onNetworkAction`境界値/NaN/権限検証・Worker Hibernation横断トークンバケット＆`popularCountsPromise`・CI最小権限 `contents:read`（Test 30・**123 PASS**・Worker `4fe3b701` ＆ Pages `8d842a3` 本番検証 `[PASS]`）、③EN `360px` 未翻訳＆隠し称号視認性改善＋GAME 04横`844x390`目視合格。
- **2027-01-01（Phase 1-B『決着スクープ記念館』・Phase 1-C『H-1段位認定』・ガイド/ヘルプ全面同期＆X実機動画6本制作）**: ①独立IndexedDB『決着スクープ記念館』（最大24枚・ラスターbase64限定・`textContent`描画・インライン2段階削除・Test 31）、②1人専用やり込み『H-1段位認定』（`src/gp_rank_store.js` 全10段階・5種つよい全勝11〜13周/3種ふつう27周設計・四段以上減点＆降段ゼロフロア保護・1280×720認定証Canvas・専用称号4種で全40称号・Test 32・**125 PASS**）、③ガイド34トピック＆「？」ヘルプ17箇所＆日英i18n全面同期、④X用純実機動画6本（`preview_rich/x_clips/`）作成。
- **2027-01-02（夜間6回目QA `nightly/2027-01-02`：Phase 1-B/1-Cファジング＆品質/EN統一・Worker `Content-Length` 防御）**: ①日次解析（7d **38人 / 46PV**・24h `title→lobby` **33.3%** 急改善・`online_room_action:2`＆`result_share:1`初観測・Worker **12/50**、`match_start:5`対24h `match_finish:0`を注視）、②記念館SVG/https/XSS注入＆H-1段位フロア割れ/`__proto__`注入ファジング完全PASS、③EN種目名表記ゆれ統一＆隠し称号半角`???`化（`visibleJp:[]`）・`360px`段位査定バナー1行化・`onlineMatches`重複加算解消・IndexedDB `db.close()`・Worker `POST /stats/play` `Content-Length` 413事前防御・初期アバター壊れアイコン防止（Test 33・**126 PASS**・`nightly/2027-01-02` 未統合承認待ち）。
