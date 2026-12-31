---
name: HUMAN TOYBOX
description: "Daytime Japanese TV variety-show pop 2D party game UI design system (Bilingual JA/EN, responsive 320px/360px mobile to 1080p+ PC/Steam, strict zero-overlap & zero-inline-JS CSP)."

colors:
  ink-outline: "#1c103b"
  surface-card: "#fffdf6"
  surface-card-sub: "#fff9e6"
  sky-daytime-base: "#7ad8ff"
  title-sky-base: "#8be0ff"
  battle-backdrop-dark: "#120b2c"
  battle-backdrop-mid: "#2c215c"
  accent-gold: "#ffe047"
  text-primary: "#1c103b"
  text-muted: "#4b3a6e"
  text-inverse: "#ffffff"
  danger-text: "#9e0b37"
  danger-bg-start: "#ffe8ef"
  danger-bg-end: "#ffb8cd"
  cta-orange-start: "#ffb703"
  cta-orange-end: "#ff5400"
  cta-blue-start: "#2ec4ff"
  cta-blue-end: "#0066ff"
  cta-pink-start: "#ff6ea8"
  cta-pink-end: "#e0115f"
  cta-green-start: "#38ef7d"
  cta-green-end: "#0ba360"
  cta-purple-start: "#b56dff"
  cta-purple-end: "#6c2bd9"
  cta-gold-start: "#ffe95c"
  cta-gold-end: "#f58200"
  sub-pill-start: "#ffffff"
  sub-pill-end: "#dff0ff"
  active-toggle-start: "#fff36b"
  active-toggle-end: "#ff9d00"
  active-toggle-ring: "#ff2a6d"

typography:
  impact:
    fontFamily: "'Luckiest Guy', 'Potta One', sans-serif"
    fontSize: "clamp(2.9rem, 13vw, 5.4rem)"
    fontWeight: 900
    lineHeight: 1.0
  h1:
    fontFamily: "'Lilita One', 'Dela Gothic One', 'M PLUS Rounded 1c', sans-serif"
    fontSize: "clamp(1.05rem, 2.5vw, 1.4rem)"
    fontWeight: 900
    lineHeight: 1.25
  game-title:
    fontFamily: "'RocknRoll One', 'M PLUS Rounded 1c', sans-serif"
    fontSize: "1.05rem"
    fontWeight: 800
    lineHeight: 1.3
  button-cta:
    fontFamily: "'Reggae One', 'M PLUS Rounded 1c', sans-serif"
    fontSize: "0.94rem"
    fontWeight: 800
    lineHeight: 1.2
  body-md:
    fontFamily: "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', sans-serif"
    fontSize: "0.86rem"
    fontWeight: 800
    lineHeight: 1.5
  body-sm:
    fontFamily: "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 800
    lineHeight: 1.45
  numeric:
    fontFamily: "'Lilita One', 'Dela Gothic One', sans-serif"
    fontSize: "1.0rem"
    fontWeight: 900
    lineHeight: 1.1

rounded:
  sm: "12px"
  md: "14px"
  lg: "22px"
  pill: "999px"

spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "20px"
  xl: "28px"

components:
  button-primary:
    backgroundColor: "{colors.cta-orange-start}"
    textColor: "{colors.text-inverse}"
    borderColor: "{colors.ink-outline}"
    borderWidth: "4px"
    outlineColor: "{colors.text-inverse}"
    outlineWidth: "3px"
    borderRadius: "{rounded.pill}"
    minHeight: "54px"
  button-sub-keycap:
    backgroundColor: "{colors.sub-pill-start}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.ink-outline}"
    borderWidth: "3.5px"
    borderRadius: "{rounded.pill}"
  toggle-active:
    backgroundColor: "{colors.active-toggle-start}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.ink-outline}"
    outlineColor: "{colors.active-toggle-ring}"
    borderRadius: "{rounded.md}"
  card-panel:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.text-primary}"
    borderColor: "{colors.ink-outline}"
    borderWidth: "4px"
    borderRadius: "{rounded.lg}"
    padding: "{spacing.lg}"
  badge-static:
    backgroundColor: "{colors.ink-outline}"
    textColor: "{colors.accent-gold}"
    borderColor: "{colors.text-inverse}"
    borderWidth: "2.5px"
    borderRadius: "{rounded.pill}"
---

# HUMAN TOYBOX Design System (`DESIGN.md`)

> **規格**: Google Labs [`DESIGN.md`](https://github.com/google-labs-code/design.md) 準拠（YAMLトークン ＋ デザイン意図・禁止事項の一体定義）。
> **適用範囲**: 『HUMAN TOYBOX（ヒューマントイボックス）』ゲーム本体の全DOM画面・モーダル・Canvas HUD（現行5種目および Step 3「顔面福笑い」・カオスモード・商用リッチ刷新）。

## 1. Visual Identity & Core Aesthetic（昼バラエティ番組 × おもちゃ箱ポップ）

- **世界観の核**: 実写の全身ポーズ写真（白フチステッカー切り抜き＋首上変顔）が主役として最も映える、**明るくポップな昼のテレビバラエティ番組スタジオ風2Dデザイン**。
- **SaaS型ミニマルUIへの平板化禁止**: 一般的なWebアプリ向けの「落ち着いたダークスレート背景」「細い1pxグレー枠線」「Interフォントの無個性カード」「紫〜青のAI量産グラデーション」は絶対に持ち込まない。
- **コミックインク統一（`{colors.ink-outline}` = `#1c103b`）**: 輪郭線・ハードシャドウ・文字フチ取りには純黒（`#000000`）ではなく、彩度を残した濃紺パープルインク `#1c103b` を一貫して使用する。
- **昼ロビーと夜バトルステージの明暗対比**:
  - **タイトル・ロビー・デッキ・作成画面**: 昼スタジオの空色〜クリーム〜ピンクの明るい背景（`{colors.sky-daytime-base}`）＋温かみのあるクリームカード（`{colors.surface-card}` `#fffdf6`）。
  - **バトル画面（`body.in-battle-mode`）**: 実写キャラの白フチステッカーとヒットエフェクトの視認性を最大化する濃紺ラジアル背景（`{colors.battle-backdrop-dark}` `#120b2c`）＋四角い外枠を撤去したフルブリード空間。

## 2. Typography Hierarchy（書体の役割別固定）

すべてのフォントは商用利用可能な Google Fonts（SIL OFL）で構成し、`src/styles/01_core_screens.css` の `:root` 変数と1対1で対応させる。

1. **インパクト演出（`--font-impact`: `{typography.impact.fontFamily}`）**: `READY / GO`・`KO`・`FINISH!!` などの決着・開始カットイン専用。必ず `paint-order: stroke fill;` と `#1c103b` 太フチを併用する。
2. **画面大見出し（`--font-heading`: `{typography.h1.fontFamily}`）**: ロビー見出し、モーダルタイトル、キャッチコピー。
3. **5種目ゲーム名＆実況（`--font-commentary`: `{typography.game-title.fontFamily}`）**: 各ゲームタイトル（おはじきスマッシュ、ぐらぐらバランスタワー等）および実況テロップ。
4. **メインボタン・モード切替（`--font-btn`: `{typography.button-cta.fontFamily}`）**: モードタブや主要CTA。
5. **本文・説明・ラベル（`--font-ui-body`: `{typography.body-md.fontFamily}`）**: `font-weight: 800` 基準でスマホ極狭画面でも潰れない丸ゴシック。
6. **数値・4桁ルーム番号（`--font-num`: `{typography.numeric.fontFamily}`）**: 能力値（`POWER → WEIGHT → SPEED → ROLL` 順固定）、4桁ルームコード、スコア。

## 3. Affordance & Interaction Rules（押せる要素と情報ラベルの厳格分離）

- **押せるボタン（立体キーキャップ質感）**:
  - メインCTA（`.img-btn`）は `4px solid #1c103b` ＋ 外側 `3px solid #ffffff` リング ＋ 下方向ハードシャドウ `0 6px 0 #1c103b` を持ち、`:active` 時に `translateY(4px)` で物理スイッチのように沈み込む。
  - サブ操作ボタン（`.mini-pill` 等）は白〜水色グラデーション（`#ffffff → #dff0ff`）＋ `0 4px 0 #1c103b` キーキャップ影を持つ。
- **押せない情報バッジ（フラット表示）**:
  - `.brand-badge` やステータスチップには立体ハードシャドウやホバー浮き上がりを付けず、ユーザーがボタンと誤認しないようにする。
- **`.active-tool` ハイライトの厳格制限（K-30）**:
  - 黄色〜オレンジ発光＋ピンク外枠（`{colors.active-toggle-start}` / `{colors.active-toggle-ring}`）は、**現在ONになっているトグル・選択中タブのみ**に許可する。
  - 「自動切り抜き」「コピー」「リセット」等の**単発アクションボタンに `.active-tool` を付けることは厳禁**（押す前から選択中に見える誤認を防ぐため）。
- **閲覧と安全編集の分離（ドラフト＆キャンセル復元）**:
  - 閲覧画面（マイデッキ等）に編集ボタンを密集させず、編集は専用モーダル／スタジオへ分離する。`✕` 閉じやキャンセル時は編集前スナップショットへ安全に復元し、軽量更新はメモリ即時反映（`0ms`）＋裏で IndexedDB 非同期保存とする。
- **長文説明の排除と中立表現**:
  - 画面上に3行以上の説明文を置かず、右上「`?`」文脈ヘルプモーダルとSVG操作図解へ集約する。
  - 表UIの文言は一般ユーザーに自然な「友達と遊ぶ」基準の中立表現で統一し、過度な配信者向けアピール文言を表画面に出さない。

## 4. Layout, Responsive & Canvas Anti-Bug Invariants（重なり・崩れ永久禁止）

新規画面・UI追加時は、以下の全ビューポートと描画ガードを実測で満たすこと。

- **検証必須ビューポート（JA / EN 両言語）**:
  - 極狭スマホ縦: `320×568` / `360×800`
  - 標準スマホ縦: `390×844`
  - スマホ横画面: `844×390`
  - デスクトップ / Steam基準: `1280×720` 以上
- **極狭360px 1行収容ルール（K-34）**:
  - 2列アクションボタンやルール選択ボタンは `white-space: nowrap` ＋ `clamp()` フォント縮小を適用し、`360px` 幅（英語は約30%長い文字列）で `getClientRects().length === 1` および `scrollWidth <= clientWidth` を満たすこと。
- **CSS Grid 横スクロール膨張防止（K-01）**:
  - Grid子要素内で横スクロールを使う場合、親Gridアイテムに必ず `min-width: 0; max-width: 100%; overflow: hidden;` を指定する。
- **Canvas 2D 文字トゲ永久防止（K-11）**:
  - 全ゲームの `ctx` / `overlayCtx` 毎フレーム描画冒頭で必ず `ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.miterLimit = 2;` を設定する。
- **開始演出の完全直列化（Rule 9）**:
  - `READY / GO` →（完全消滅＋余白）→ `先攻コイントス` →（完全消滅＋余白）→ `〇〇の番！` → 操作解禁、の順で直列実行し、カットイン同士を絶対に重ねない。

## 5. Iconography, Assets & Strict CSP Guardrails

- **アイコン方針**:
  - OS間で見た目やベースラインがズレる生絵文字の多用を避け、丸端ストローク（`stroke-linecap="round"; stroke-linejoin="round"`）の統一インラインSVGまたは **Lucide**（ISCライセンス・帰属表記不要）＋ `#1c103b` フチ取り／ドロップシャドウを使用する。
- **厳格CSP準拠（K-28）**:
  - `public/_headers` の `script-src` は `'unsafe-inline'` / `'unsafe-eval'` 完全禁止。HTML内のインライン `<script>`（JSON-LD除く）および `onclick=` 等のインラインイベント属性は一切記述せず、すべて外部ESモジュールからバインドする。
