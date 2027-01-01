// =========================================================================
// HUMAN TOYBOX — Bilingual JA / EN Internationalization Engine (Step 1-B)
// ・初回は URL ?lang=en/ja ＞ 保存設定 ＞ navigator.language で自動判定
// ・DOMテキストノードの元の日本語を WeakMap 保持し、JA⇄EN 何度切替えても無劣化復元
// ・全画面HTML・動的ルール要約・トースト・5種目HUD・遊び方ガイドを網羅
// =========================================================================

export const LANG_STORAGE_KEY = 'htb_lang_v1';

function detectInitialLang() {
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const q = new URLSearchParams(window.location.search).get('lang');
      if (q === 'en' || q === 'ja') return q;
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined') {
      if (window.__HTB_FORCE_LANG__ === 'en' || window.__HTB_FORCE_LANG__ === 'ja') {
        return window.__HTB_FORCE_LANG__;
      }
      if (typeof document !== 'undefined') {
        const forced = document.body?.dataset?.forceLang;
        if (forced === 'en' || forced === 'ja') return forced;
      }
      const p = window.location?.pathname || '';
      if (p === '/en' || p.startsWith('/en/')) return 'en';
    }
  } catch (_) {}
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'en' || saved === 'ja') return saved;
    }
  } catch (_) {}
  try {
    if (typeof navigator !== 'undefined') {
      const navLang = (navigator.language || navigator.languages?.[0] || 'ja').toLowerCase();
      return navLang.startsWith('ja') ? 'ja' : 'en';
    }
  } catch (_) {}
  return 'ja';
}

let currentLang = detectInitialLang();
const langListeners = new Set();

export function getLang() {
  return currentLang;
}

export function isEn() {
  return currentLang === 'en';
}

/**
 * インライン2言語ヘルパー：現在の言語に応じて ja / en を返す
 */
export function t(ja, en) {
  return currentLang === 'en' ? en : ja;
}

/**
 * 既定プレイヤー名（プレイヤー1/2・ゲスト2P）のみENモードで自然英訳し、自由入力ニックネームは保持
 */
export function formatPlayerDisplayName(rawName, fallback = 'Player 1') {
  const s = String(rawName || '').trim();
  if (!s) return fallback;
  if (currentLang !== 'en') return s;
  if (s === 'プレイヤー1') return 'Player 1';
  if (s === 'プレイヤー2') return 'Player 2';
  if (s === 'ゲスト2P') return 'Guest 2P';
  if (s === 'ホスト1P') return 'Host 1P';
  return s;
}

export function onLangChange(fn) {
  langListeners.add(fn);
  return () => langListeners.delete(fn);
}

// =========================================================================
// 1. 静的HTML＆UIラベル完全対訳辞書（正規化テキスト一致）
// =========================================================================
export const UI_EN_EXACT = {
  // Meta & Title
  'HUMAN TOYBOX（ヒューマントイボックス）｜実写ポーズ切り抜きパーティ大乱闘！': 'HUMAN TOYBOX — Cutout Photo Physics Party!',
  '設定': 'Settings',
  '＼ 実写ポーズ切り抜きパーティ大乱闘 ／': '＼ Real-Photo Cutout Physics Party! ／',
  'ゲームスタート！': 'START GAME!',
  'なにするゲーム？？': 'HOW IT WORKS?',
  'プレイ開始で利用規約に同意したものとみなします': 'By playing, you agree to the Terms of Use.',
  '利用規約・プライバシーポリシー': 'Terms & Privacy Policy',
  '利用規約': 'Terms',
  '公式X': 'Official X',
  '公式SNS・規約': 'Official SNS & Terms',
  '🔰 迷ったらコレ！（人気No.1）': '🔰 Start Here! (#1 Popular)',
  '画像追加・オンライン利用の確認': 'Photo & Online Terms Check',
  '安心して遊ぶため、初回のみ以下の3点をご確認ください。': 'Please confirm these 3 points once before adding images or playing online.',
  '① 他人・有名人の無断画像はNG': '1. Own or Permitted Images Only',
  '自分自身・許可を得た友達・自作イラスト／立ち絵のみ使用できます。': 'Only use photos of yourself, permitted friends, or your own artwork/avatars.',
  '② 公序良俗に反する画像はNG': '2. Keep It Clean & Safe',
  '過度に露出した画像や不適切な名前・セリフは禁止です（端末内AIで自動ブロック）。': 'Explicit images or offensive names/lines are prohibited (blocked by local AI).',
  '③ オンライン・配信時の映り込み注意': '3. Online & Stream Visibility',
  'オンライン対戦では相手画面（配信中を含む）にキャラが表示されます。顔出しを控えたい時は「顔隠し」をご利用ください。': 'Your fighter appears on your rival’s screen (including streams). Use Face Mask if needed.',
  '利用規約・配信ガイドライン全文を見る ↗': 'Read Full Terms & Streaming Guidelines ↗',
  'やめる': 'Cancel',
  '同意して進む': 'Agree & Continue',
  'シェア画像': 'Share Card',
  '決着スクープ画像': 'Match Scoop Image',
  '号外新聞': 'News Extra',
  '表彰台＆犬神家': 'Podium & Crater',
  '特番バラエティ': 'Variety TV',
  '見出し変更 ↻': 'Reroll ↻',
  '画像を生成中...': 'Generating image...',
  '画像を保存': 'Save Image',
  '共有・送る': 'Share',
  'Xでポスト': 'Post on X',
  '※「Xでポスト」は画像を自動保存してから投稿画面を開きます': '* "Post on X" saves the image first so you can attach it right away.',
  '決着スクープ記念館': 'Scoop Album',
  '記念館に保存': 'Save to Album',
  '記念館を見る': 'Open Album',
  '保存済 ✓': 'Saved ✓',
  '保存したスクープを見返し・再共有': 'Browse & reshare saved scoops',
  '表彰台': 'Podium',
  '特番': 'Variety',
  'まだ保存されたスクープがありません': 'No saved scoops yet',
  '決着後の「決着スクープ画像」から保存すると、ここに最大24枚コレクションできます。': 'Save up to 24 favorite scoops from the Match Scoop modal after any battle.',
  '← 一覧へ戻る': '← Back',
  'この1枚を削除': 'Delete Scoop',
  '本当に削除しますか？': 'Delete this scoop?',
  '削除する': 'Delete',
  '保存済み決着スクープ画像': 'Saved Match Scoop Image',
  'H-1段位認定（1人用）': 'H-1 Solo Rank',
  '認定証': 'Certificate',
  '認定証を見る': 'Certificate',
  'H-1段位認定証': 'H-1 Certificate',
  'H-1段位認定証プレビュー': 'H-1 Rank Certificate Preview',
  '認定証を保存': 'Save Cert',
  '称号を装備': 'Equip Title',
  '未認定': 'Unranked',
  '初段': '1st Dan',
  '二段': '2nd Dan',
  '三段': '3rd Dan',
  '四段': '4th Dan',
  '五段': '5th Dan',
  '師範': 'Master',
  '名人': 'Grandmaster',
  '達人': 'Virtuoso',
  '皆伝': 'Kaiden',
  '称号コレクション': 'Titles Collection',
  '称号を変更': 'Change Title',
  '待機室名札・決着スクープの肩書き': 'Waiting-room & Match Scoop title',
  '現在の肩書き（待機室・決着スクープに反映）': 'Equipped Title (Waiting Room & Match Scoop)',
  '外す': 'Remove',
  'すべて': 'All',
  '基本': 'Basics',
  '種目別': 'Games',
  'やり込み': 'Mastery',
  '装備中': 'Equipped',
  '解放済': 'Unlocked',
  '未解放': 'Locked',
  '隠し称号': 'Secret',
  'なし（表示しない）': 'None (Hidden)',
  '※ 全種目標準ルールで公平に連戦します（個別設定は保持）': '* All events use standard rules (your solo settings stay saved).',
  '利用規約・配信ガイドライン・プライバシー': 'Terms, Streaming Guidelines & Privacy',
  'スマホを横向きに持ち替えよう！': 'Rotate your phone horizontally!',

  // Lobby
  '遊び方ガイド': 'Guide',
  'ゲームをシェア': 'Share',
  'キャラを作る': 'Create Fighter',
  'カスタマイズ': 'Customize',
  'シングルプレイ': 'Single Play',
  'ひとりでCPU対戦・記録に挑戦': 'Solo vs CPU & High Scores',
  'マルチプレイ': 'Online Match',
  'オンライン対戦': 'Online Match',
  '4桁ルームで離れた友達と対戦': '4-Digit Rooms with Friends Online',
  'ワンタップ招待リンクや4桁番号で離れた友達とオンライン対戦！': 'Battle friends online with a 1-tap invite or 4-digit code!',
  'ワンボタンでルーム招待を送る！': '1-Tap Room Invite!',
  '4桁番号入力 / 設定': '4-Digit Room',
  '4桁番号で参加': 'Join 4-Digit Room',
  'オンライン対戦：ワンボタン招待 ＆ 4桁ルーム': 'Online Match: 1-Tap Invite & 4-Digit Room',
  '未接続（ワンボタン招待でルームを作るか、4桁番号で参加してね）': 'Offline (Create a room or enter a 4-digit code to battle online)',
  'オンライン合流完了！ホスト（1P）が種目・ルールを選んでバトル開始できます': 'Connected! Host (1P) picks game & rules to start the match!',

  // 6 Games Cards & Titles
  'おはじきスマッシュ': 'Ohajiki Smash',
  'ポーズそのままゴロゴロ回転！': 'Spin & launch real-photo poses! ',
  '壁を割って相手を場外へ弾き飛ばせ！': 'Break walls & knock foes out!',
  '約2分': '~2 min',
  '物理おはじき': 'Physics Sling',

  'ぐらぐらバランスタワー': 'Wobble Tower',
  '交互に回転投下して積み上げろ！': 'Rotate & stack poses in turns! ',
  '手足を引っかけて崩した方が負け！': 'Hook limbs — topple it & lose!',
  '物理タワー': 'Physics Stack',

  'ぼこすかタイマンバトル': 'Slapstick 1v1',
  '弱・強・持続ガード＆': 'Light, Heavy, Guard & ',
  'タイプ別必殺技のHP制実写格ゲー！': 'Type Specials in a 1v1 fighter!',
  '約1分': '~1 min',
  '3すくみ格闘': '1v1 Fighter',

  'ドキドキしょうがいパニック': 'Panic Obstacle Run',
  '迫るカベ穴・ハードル・サメを突破！': 'Dodge walls, hurdles & sharks! ',
  '引っかかると水プールへドボン！': 'Get hit & splash into the pool!',
  '反射アクション': 'Reflex Action',

  'ぞろぞろニセモノかくれんぼ': 'Clone Hide & Seek',
  'ニセモノ大群衆の中から、': 'Spot the ONE real target ',
  '「たった1体の本物」を早押し捕獲！': 'in a chaotic crowd of fakes!',
  '早押し観察': 'Quick Spot',

  'H-1グランプリ': 'H-1 Grand Prix',
  '多彩な種目を連戦して': 'Compete across multiple events ',
  '総合チャンピオンを決めるツアー！': 'to crown the Grand Champion!',
  '3〜5連戦': '3–5 Events',
  '総合ツアー': 'Party Tour',

  // Navigation & Common
  'ロビーへ戻る': 'Lobby',
  'ゲームに戻る': 'Back',
  'デッキへ戻る': 'Deck',
  'タイトルへ戻る': 'Back to Title',
  '閉じる ✕': 'Close ✕',
  '閉じる': 'Close',
  '◀ 戻る': '◀ Back',
  'キャンセル': 'Cancel',
  '決定': 'OK',
  'はい': 'Yes',
  'いいえ': 'No',
  '確認': 'Confirm',
  '本当に実行しますか？': 'Are you sure?',
  '実行する': 'Confirm',
  'ヘルプ': 'Help',
  '操作ガイド': 'Controls',

  // Prep Screen & Rules
  'シングルプレイ（VS CPU）': 'Single Play (VS CPU)',
  'マルチプレイ（オンライン対戦）': 'Online Match',
  'ルール・設定': 'Rules & Options',
  '勝利ルール': 'Win Rules',
  '外周のクッション壁を割って穴を開け、相手を場外へ弾き落とそう！': 'Break outer cushion walls & knock your rival out of the ring!',
  'おはじきスマッシュ設定': 'Ohajiki Smash Rules',
  'ふつうに遊ぶ（標準ルールに戻す）': 'Standard Rules (Reset)',
  'ルールを細かく変える': 'Customize Rules',
  '勝利条件（時間無制限）': 'Win Target (No Time Limit)',
  '★1勝': '★1 Win',
  '★2勝': '★2 Wins',
  '★3勝': '★3 Wins',
  '★4勝': '★4 Wins',
  '★5勝': '★5 Wins',
  'ステージ選択': 'Stage',
  '標準土俵': 'Classic',
  'ツルツル氷の床': 'Slippery Ice',
  'ゴツゴツ石の床': 'Heavy Stone',
  'キャラサイズ': 'Fighter Size',
  'ミニキャラ': 'Mini',
  '通常サイズ': 'Normal',
  'デカキャラ': 'Giant',
  '罠ギミック数（全5種からランダム分散）': 'Traps & Gimmicks (Random 5 Types)',
  '少（5個）': 'Low (5)',
  '普通（8個）': 'Mid (8)',
  '多（12個）': 'High (12)',

  'バランスタワー設定': 'Wobble Tower Rules',
  '台座ステージ選択': 'Pedestal',
  '標準台座': 'Standard',
  '極細台座': 'Narrow',
  'シーソー台座': 'Seesaw',
  '強風ハプニング': 'Wind Gusts',
  '無風': 'No Wind',
  '6体目〜強風': 'From 6th',
  '開幕から強風': 'From Start',
  '1手の持ち時間': 'Turn Timer',
  '20秒': '20s',
  '30秒': '30s',
  '無制限': 'No Limit',

  'ぼこすかタイマンバトル設定': 'Slapstick 1v1 Rules',
  '勝利条件（先取本数）': 'Match Length',
  '1本勝負': 'First to 1',
  '2本先取': 'First to 2',
  '3本先取': 'First to 3',
  'ステージ（穴なし・地続き）': 'Arena Floor',
  '標準アリーナ': 'Classic Arena',
  'ツルツル氷': 'Slippery Ice',

  'ドキドキしょうがいパニック設定': 'Panic Obstacle Rules',
  '出題コース': 'Course',
  'ミックス': 'Mix',
  'シルエット祭り': 'Wall Rush',
  'ハードル＆サメ': 'Hurdle & Shark',
  'ライフ数（ミス許容）': 'Lives',

  'ぞろぞろニセモノかくれんぼ設定': 'Clone Hide & Seek Rules',
  '5本先取': 'First to 5',

  'グランプリ連戦コース選択': 'Grand Prix Course',
  '厳選3種目ツアー': '3-Event Tour',
  '全5種目フル制覇！': 'Full 5-Event Tour!',

  'CPUのつよさ': 'CPU Difficulty',
  'よわい': 'Easy',
  'ふつう': 'Normal',
  'つよい': 'Hard',

  '出場するキャラをデッキからえらぶ': 'Select Fighter from Deck',
  '出場するキャラ（複数選択でランダム降下）': 'Select Fighters (Random Drop)',
  'あなた': 'You',
  'プレイヤー1': 'Player 1',
  'プレイヤー2': 'Player 2',
  '選んだキャラがランダム順で降ってきます': 'Selected fighters drop in random order',
  'マイキャラデッキ（タップでセット）': 'My Fighter Deck (Tap to Equip)',
  'カスタマイズ（一覧へ）': 'Customize (Deck)',
  'バトル開始！': 'START BATTLE!',
  'この設定でバトル開始！': 'START BATTLE!',

  // Deck Screen & Customize Modal
  'マイキャラデッキ一覧': 'My Fighter Deck',
  '登録済みキャラ（最大16体）': 'Saved Fighters (Max 16)',
  'キャラパック保存': 'Export Pack',
  'パック読込': 'Import Pack',
  'キャラ名': 'Name',
  '名前を変更': 'Rename',
  'キャラをカスタマイズ': 'Customize Fighter',
  '変顔を見る': 'Funny Face',
  '通常顔に戻す': 'Normal Face',
  'ポーズ骨格から自動計算（バランス型）': 'Auto-calculated from pose silhouette',
  'タイプ：': 'Type: ',
  '格ゲー技ポーズ（GAME 03）': '1v1 Move Poses (GAME 03)',
  '弱攻撃': 'Light',
  '強攻撃': 'Heavy',
  'ガード': 'Guard',
  '弱タメ': 'Uppercut',
  '強タメ': 'Throw',
  'SP必殺': 'SP Move',
  '自動変形': 'Auto',
  '登録済': 'Custom',
  '一言吹き出し（最大12文字）': 'Speech Bubbles (Max 12 chars)',
  '攻撃・成功': 'Attack / Win',
  '被弾・ミス': 'Hit / Miss',
  'KO・負け': 'KO / Lose',
  '未保存の変更があります（「変更を保存」で確定）': 'Unsaved changes (tap Save Changes to keep)',
  '元に戻す': 'Undo',
  '変更を保存': 'Save Changes',
  'キャラ削除': 'Delete Fighter',
  '全身を編集': 'Edit Full Body',
  '詳細編集': 'Edit',
  '再撮影': 'Retake',
  '写真を選択': 'Choose Photo',
  '変顔を編集': 'Edit Funny Face',
  '変顔を解除': 'Clear Face',
  '技ポーズを編集（GAME 03）': 'Edit 1v1 Move Poses (GAME 03)',
  '写真': 'Photo',
  '解除': 'Clear',
  'キャラ名を変更（最大12文字）': 'Rename Fighter (Max 12 chars)',
  '最大12文字まで入力できます': 'Up to 12 characters',
  '入れ替えるキャラを選ぼう（最大16体）': 'Choose Fighter to Replace (Max 16)',
  'デッキがいっぱいです。入れ替えるキャラを1体選んでください。': 'Deck is full. Select a fighter to overwrite.',
  '空き枠分だけ追加する': 'Fill Empty Slots Only',
  '入れ替えて保存！': 'Replace & Save!',
  '入れ替えて保存': 'Replace & Save',

  // Customize Menu / Profile / Stamps
  'カスタマイズメニュー': 'Customize Menu',
  'プレイヤー設定': 'Player Profile',
  '名前・プレイヤー画像の変更': 'Edit name & player icon',
  'キャラ・技ポーズ・セリフの編集': 'Edit fighters, poses & quotes',
  '対戦スタンプ編集': 'Battle Stamps',
  '対戦スタンプのアイコンと文言を編集': 'Edit in-battle stamp icons & text',
  'プレイヤー名（最大6文字）': 'Player Name (Max 6 chars)',
  'プレイヤー画像': 'Player Icon',
  '現在のプレイヤー画像': 'Current Icon',
  '未登録（各試合の使用キャラ画像を自動表示）': 'Not set (uses active fighter icon)',
  '写真を選ぶ': 'Choose Photo',
  'キャラ表示に戻す': 'Use Fighter Icon',
  '切り抜き位置を調整（ドラッグ＆拡大）': 'Adjust Crop (Drag & Zoom)',
  '縮小': 'Zoom Out',
  '拡大': 'Zoom In',
  'この位置で丸く切り取って保存！': 'Crop Circle & Save!',
  '初期スタンプに戻す': 'Reset Defaults',
  'スタンプ設定（全4枠・最大8文字）': 'Stamps (4 Slots, Max 8 chars)',
  'このスタンプ設定を保存する！': 'Save Stamps!',

  // Cutout Creator & Photo Editor Studio
  '写真を選ぶだけでAI自動切り抜き！': 'Pick any photo for instant AI cutout!',
  '写真取り込み ＆ 登録': 'Photo Import & Create',
  '写真を取り込めませんでした': 'Could not load photo',
  '明るい場所で全身が写った写真をもう一度取り込んでください。': 'Please try a clear, well-lit full-body photo.',
  '① 全身ポーズ（必須）': '1. Full-Body Pose (Required)',
  '全身を撮影': 'Take Full-Body',
  '写真ファイルを選択': 'Choose Photo',
  'ポーズのシルエット比率から標準バランスで自動計算中': 'Auto-calculating stats from pose silhouette...',
  '② 変顔（任意・顔のみ）': '2. Funny Face (Optional, Face Only)',
  '変顔を撮影': 'Take Funny Face',
  '未登録（自動）': 'Not Set (Auto)',
  '顔抽出OK!': 'Face Ready!',
  'ムチャぶりお題ガチャ': 'Crazy Pose Prompt Gacha',
  'お題を回す': 'Spin Prompt',
  'このお題風の名前にする': 'Use Prompt Name',
  '③ キャラ名 ＆ 保存': '3. Fighter Name & Save',
  '写真ポーズから名前をつける': 'Auto-Name from Pose',
  'オンライン対戦相手がこのキャラを図鑑に保存して使うことを許可': 'Allow online opponents to save this fighter to their deck',
  '自分自身または許可を得た写真です（無断使用・著名人画像は禁止）': 'I confirm this is my photo or used with permission (no unauthorized photos)',
  'デッキに保存！': 'Save to Deck!',
  '変更を上書き保存！': 'Save Changes!',
  '別キャラとして新規保存する': 'Save as New Fighter',

  // Photo Editor Studio
  '拡大して細かく切抜・顔隠しを編集！': 'Zoom in to fine-tune cutout & face mask!',
  '戻す': 'Undo',
  '進む': 'Redo',
  '編集完了': 'Done',
  '移動': 'Pan',
  '透過': 'Clear',
  '緑': 'Green',
  '黒': 'Dark',
  'ホイール拡大 / 右ドラッグ移動 / 2本指ピンチ': 'Scroll to zoom / Right-drag to pan / Pinch',
  '切抜・ブラシ': 'Cutout / Brush',
  '顔隠し': 'Face Mask',
  'サイズ・回転': 'Size / Rotate',
  '自動切り抜き': 'Auto Cutout',
  '実写人物AI': 'Real Human AI',
  '二次元高精細AI': 'Anime / Art AI',
  '透過PNGそのまま': 'Keep Transparent PNG',
  'GB・単色透過': 'Chroma Key',
  'AI判定の広さ': 'AI Mask Margin',
  '自動（四隅の色）': 'Auto (Corners)',
  'グリーンバック(GB)': 'Green Screen',
  'ブルーバック(BB)': 'Blue Screen',
  '白背景': 'White BG',
  '感度': 'Tolerance',
  '手動仕上げブラシ': 'Manual Brush',
  '消しゴム': 'Eraser',
  '復元ブラシ': 'Restore',
  'モザイク筆': 'Mosaic Pen',
  '初期に戻す': 'Reset',
  '形：': 'Shape:',
  '● 丸': '● Circle',
  '■ 四角': '■ Square',
  '▬ 棒': '▬ Bar',
  '向き：': 'Angle:',
  '横 ▬': 'Horiz ▬',
  '縦 ▮': 'Vert ▮',
  '斜め ╲': 'Diag ╲',
  '斜め ╱': 'Diag ╱',
  '太さ': 'Brush Size',
  '顔だけモザイク・目隠し': 'Burn-In Face Privacy Mask',
  '顔位置を自動検出': 'Auto-Detect Face',
  'OFF（素顔）': 'OFF (Show Face)',
  'モザイク': 'Pixel Mosaic',
  '黒目線': 'Censor Bar',
  'グラサン': 'Sunglasses',
  'お面': 'Funny Mask',
  'サイズ': 'Size',
  '粗さ': 'Coarseness',
  '傾き': 'Tilt',
  'サイズ・回転・反転': 'Scale, Rotate & Flip',
  'キャラ倍率': 'Scale',
  '傾き回転': 'Rotation',
  '左右反転': 'Flip Horizontal',
  '中央フィット': 'Center Fit',
  'リセット': 'Reset',

  // Selfie & Hurt Choice Modals
  '3秒タイマー全身撮影': '3s Timer Pose Camera',
  '変顔を撮影しよう！': 'Snap a Funny Face!',
  'カメラ機器を自動選択中...': 'Detecting camera...',
  '前後切替': 'Flip Cam',
  '自由に変顔して撮ろう！': 'Make any funny face & snap!',
  '髪ごと首から上を自動切り取りします': 'Auto-cuts head & hair cleanly',
  '今すぐ撮影！': 'Snap Now!',
  '3秒タイマー撮影': '3s Timer Snap',
  '変顔の仕上げ方を選ぼう！': 'How to finish your funny face?',
  '自動で切り取る': 'Auto Cutout',
  '自分で編集する': 'Edit Manually',

  // Online Room & Share Modal
  'マルチプレイ：ワンボタン招待 ＆ 4桁ルーム通信': 'Multiplayer: 1-Tap Invite & 4-Digit Room',
  '離れた友達とワンタップ招待でオンライン対戦！': 'Battle friends online with a 1-tap invite!',
  'ご利用にあたって：': 'Online Notice: ',
  'オンライン対戦ではキャラ画像・名前・セリフが相手の画面に表示されます（': 'In online rooms, your fighter image, name & quips are shown to your opponent (',
  '）。': ').',
  '読み込み中...': 'Loading...',
  '利用規約・画像ガイドライン': 'Terms & Image Guidelines',
  '初期ON：合流した相手を最初は安全な「？シルエット」で保護表示し、手元確認→ワンタップで実写解禁できます！': 'ON by default: New guests appear as a safe "?" silhouette until you preview & reveal!',
  'セーフモード: ON (保護中)': 'Safe Mode: ON (Protected)',
  'セーフモード: OFF': 'Safe Mode: OFF',
  'ルームを作ってワンボタン招待！（ホスト1P）': 'Create Room & 1-Tap Invite! (Host 1P)',
  '待機中のルーム番号': 'Waiting Room Code',
  'スマホ共有シートで送る': 'Share via Device Sheet',
  'LINEでカード招待送信': 'Invite via LINE',
  'Discord用に招待文コピー': 'Copy for Discord',
  'X（Twitter）で募集ポスト': 'Post on X (Twitter)',
  'リンクをコピー': 'Copy Link',
  'QRコード表示': 'Show QR Code',
  'または相手から聞いた4桁番号を手入力して参加': 'Or enter a 4-digit room code to join',
  '番号で参加（2P）': 'Join by Code (2P)',
  '🎪 触れる控え室（キャラをタップしてつつくと跳ねて喋るぞ！）': '🎪 Interactive Waiting Room (Tap fighters to poke!)',
  '相手とリアルタイム連動': 'Synced Live',
  '友達の合流を待機中...': 'Waiting for a friend...',
  '相手を待機中...': 'Waiting for opponent...',
  '相手のキャラ': 'Opponent',
  'オンライン合流完了！ロビーまたは遊び画面からスタートすると同時に対戦が始まります': 'Connected! Start any game from Lobby or Prep to begin together!',
  'ホスト（1P）が種目・ルールを設定中（閲覧専用）': 'Host (1P) controls game & rules (View Only)',
  'ホスト（1P）の次の操作を待っています…': 'Waiting for Host (1P)...',
  '相手がキャラ選択中…': 'Opponent is picking a fighter...',
  '👁 手元で小さく確認': '👁 Private Preview',
  '実写を解禁OK': 'Reveal Photo',
  '🔄 サンプルキャラに強制変更': '🔄 Replace with Sample',
  'このキャラを自分のデッキに保存！': 'Save Fighter to My Deck!',
  '切断・ブロック': 'Disconnect & Block',

  '友達を『HUMAN TOYBOX』に招待！': 'Invite Friends to HUMAN TOYBOX!',
  '対戦ルームに呼ぶ（0秒自動合流）': 'Invite to Battle Room',
  'ゲームURLだけを教える': 'Share Game URL Only',
  '自動合流ルーム番号：': 'Auto-Join Room Code:',
  '（相手は番号入力なしで繋がります！）': '(Friends join automatically via link!)',
  '近くにいる友達はスマホ標準カメラでQRをかざすだけで起動！': 'Friends nearby can just scan the QR code!',
  'LINE・Discord・X プレビュー対応済': 'Rich link preview ready for LINE / Discord / X',
  'HUMAN TOYBOX｜実写ポーズ切り抜き大乱闘！': 'HUMAN TOYBOX — Cutout Photo Physics Party!',
  'スマホ共有シート': 'Share Sheet',
  'LINEで送信': 'Send via LINE',
  'Discord用コピー': 'Copy for Discord',
  'Xでポスト': 'Post on X',
  'URLコピー': 'Copy URL',

  // Battle HUD & Result Overlay
  '次の種目へ進む': 'Next Event',
  'もう1回！': 'Rematch!',
  '勝敗カード': 'Result Card',
  '準備へ': 'To Prep',
  '必殺SP 0%': 'SP 0%',
  'キャラを投下！ ▼': 'DROP! ▼',
  '↺ 15°左': '↺ 15°L',
  '15°右 ↻': '15°R ↻',
  '↺ 左45°': '↺ 45°L',
  '右45° ↻': '45°R ↻',
  'シェアする': 'Share',
  '画像を保存': 'Save Image',
  '🏆 本日のバラエティMVP称号': '🏆 Variety MVP Title',
  'うおおお!! 魂の激突だァァ!!': 'WHOA!! EPIC CLASH!!',
  'チーン…': 'Oof...',
  '完': 'FIN',
  '試合を中止して準備画面に戻りますか？': 'Quit match and return to prep screen?',
  '試合を中止して、2人とも準備画面に戻りますか？': 'End the match and return both players to Prep?',
  '対戦を抜けて、オンラインルームから退出しますか？': 'Leave the match and exit the online room?',

  // Settings Modal
  'ゲーム設定': 'Game Settings',
  '言語 / Language': 'Language / 言語',
  '試合を中止する': 'Quit Match',
  'ルームから退出する': 'Leave Online Room',
  'バトル中の設定メニュー': 'In-Match Settings Menu',
  'シングルプレイ中は右上の「設定（⚙）」を開くと試合が自動で一時停止！オンライン対戦中は同期維持のため試合を止めずに音量調整や1行ガイド確認ができ、ホストは試合中止（全員準備画面へ）、ゲストはルーム退出が行えます。': 'In Single-Player, opening Settings (⚙) pauses the match! In Online matches, gameplay continues in real time to stay synced while you adjust audio or check controls; Host can abort to Prep for both players, and Guest can leave the room.',
  'サウンド設定': 'Sound Settings',
  'サウンド ON': 'Sound ON',
  'サウンド OFF': 'Sound OFF',
  '効果音': 'SFX',
  '効果音テスト': 'Test SFX',
  '表示・サポート・安全設定': 'Display, Assist & Safety',
  'ぼこすかタイマンバトル ボタン配置': 'Slapstick 1v1 Button Layout',
  '透過丸ボタンの位置・大きさ・透過度を自由変更': 'Customize touch button position, size & opacity',
  '配置編集': 'Edit Layout',
  '画面揺れ演出': 'Screen Shake',
  '激突・KO時のカメラシェイク': 'Camera shake on hits & KOs',
  '点滅・フラッシュ控えめ': 'Reduce Flash',
  '強い光・揺れを抑えて見やすく': 'Tone down bright flashes & strobes',
  '色覚サポート': 'Colorblind Assist',
  '1Pに★・2Pに◆マークを併記': 'Show ★ for 1P and ◆ for 2P',
  '初回シルエット保護': 'First-Join Silhouette',
  '初見の相手キャラをシルエット表示': 'Mask new rivals as safe silhouettes',
  '相手の写真をシルエット保護': 'Mask new online opponents as silhouettes',
  'ブロック管理': 'Blocked Users',
  'ブロック中：': 'Blocked: ',
  '件': '',
  '全解除': 'Clear All',
  'サウンド・素材・ライセンスクレジット': 'Audio, Assets & License Credits',
  '効果音（SE）：': 'Sound Effects:',
  'アイコン：': 'Icons:',
  'フォント：': 'Fonts:',
  '描画エンジン：': 'Renderer:',
  '物理演算：': 'Physics:',
  '初期値に戻す': 'Reset Defaults',
  '設定を保存して閉じる': 'Save & Close',

  // Ragdoll Layout Editor
  'ぼこすかタイマンバトル ボタン配置カスタム': 'Slapstick 1v1 Button Layout',
  '標準（左ガード＋右3技）': 'Standard (Left Guard + Right 3)',
  '右利き集中（右下4ボタン）': 'Right-Hand Cluster (Bottom-Right 4)',
  '左利き反転': 'Left-Hand Mirror',
  '大きさ': 'Size',
  '透過濃さ': 'Opacity',
  '初期配置に戻す': 'Reset Layout',
  'この配置で保存': 'Save Layout',

  // What Is Game Modal
  'HUMAN TOYBOXって': 'What is HUMAN TOYBOX?',
  '登録不要・無料 ／ 1人CPU＆4桁オンライン対戦': 'Free, No Sign-up / Solo CPU & 4-Digit Online',
  '撮った全身ポーズ写真が、': 'Turn any full-body photo',
  'そのまま5大ゲームで大暴れ!!': 'into a chaotic physics fighter!!',
  'AIが2秒で自動切り抜き＆能力値化！初期キャラ4体入りなので写真なしでも0秒で遊べます。': '2-second AI cutout & pose-based stats! Includes 4 starter fighters so you can play in 0 seconds.',
  'カンタン3ステップで即バトル!!': '3 Easy Steps to Instant Chaos!!',
  'ポーズ写真をパシャッ！': 'Snap a Pose Photo!',
  'カメラ撮影・手持ち写真・VTuber透過PNGもOK': 'Camera, photo album, or VTuber PNGs OK!',
  'AIが2秒でキャラ化！': '2-Sec AI Cutout!',
  '白フチ自動切り抜き＋顔モザイク焼き込み安心': 'Sticker outline + burn-in face privacy mask',
  'ポーズのまま物理バトル!!': 'Physics Party Battle!!',
  '弾き飛ばし・積み上げ・格ゲーなど全5種目！': '5 wild games: Sling, Stack, 1v1 & more!',
  '全5種目＋H-1グランプリで遊べます！': '5 Minigames + H-1 Grand Prix Tour!',
  '引っ張り物理×壁破壊×BANK HIT!': 'Pull-sling physics × Wall break × BANK HIT!',
  '15°回転＆重心物理で高く積め！': '15° rotate & physics balance tower!',
  '3すくみ＆6技ポーズ実写格ゲー！': 'Rock-paper-scissors & 6 custom pose moves!',
  '45°回転＆ジャンプで壁とサメ突破！': '45° rotate & jump past walls & sharks!',
  '変装大群衆から本物1体を早押し！': 'Spot the 1 real fighter in a crowd of fakes!',
  '3種目／全5種目の総合連戦ツアー！': '3-event or full 5-event championship tour!',
  'ここが面白い＆安心ポイント': 'Highlights & Privacy Safety',
  'ポーズで決まる4能力値': 'Pose-Driven 4 Stats',
  'POWER・WEIGHT・SPEED・ROLLの4タイプへ自動計算＆専用必殺SPが変化！': 'Pose shape sets POWER / WEIGHT / SPEED / ROLL & your unique SP move!',
  '初期4体で0秒プレイ': '4 Starters — Play in 0s',
  '全6技ポーズ＆変顔登録済の4体入り！写真なしですぐCPU戦＆オンライン対戦OK。': '4 preset fighters with 6 moves & funny faces included right away.',
  '顔隠し焼き込み＆ローカル完結': '100% Local & Face-Safe',
  '478点AI顔隠しをピクセル焼き込み！写真は外部サーバー送信ゼロで安心。': '478-point AI face mask burned into pixels. Zero external photo uploads.',
  '変顔・スタンプ・勝敗カード': 'Funny Faces & Result Cards',
  '顔だけ変顔切替や対戦スタンプ、決着後の勝敗カード画像保存に対応！': 'Dynamic funny-face swaps, stamps & shareable victory cards!',
  'スクープ記念館・称号・段位': 'Scoop Album, Titles & Rank',
  '3構図の決着スクープ＆記念館保存、称号40種や1人用H-1段位認定に対応！': '3-style Match Scoops & Album gallery, 40 Titles & Solo H-1 Dan Ranks!',
  '詳しい遊び方・操作ガイドを見る ▶': 'Open Full How-to-Play Guide ▶',

  // Guide Modal & Context Help (Phase 1-A/B/C synced)
  '遊び方ガイド・ヘルプ': 'How to Play & Help',
  '遊び方ガイド全体を見る': 'Open Full Guide',
  '決着スクープ画像・記念館ガイド': 'Match Scoop & Album Guide',
  '決着スクープ記念館（マイアルバム）': 'Scoop Album (My Gallery)',
  '称号コレクション（全40種）': 'Titles Collection (40 Titles)',
  'H-1段位認定＆認定証（1人プレイ専用）': 'Solo H-1 Dan Rank & Certificate',
  '段位認定(1人用)': 'Solo Rank',
  '設定オプション': 'Rule Options',
  'ルール・設定オプション説明': 'Rule & Option Details',
  'グランプリ連戦コース（全種目標準ルール固定）': 'Grand Prix Courses (Standard Rules)',
  'おはじき→タワー→ニセモノかくれんぼ': 'Ohajiki → Tower → Clone Hide & Seek',
  '全5ゲーム通しで真の王者決定': 'All 5 games back-to-back for the crown',
  'CPUのつよさ（全ゲーム共通・シングル対戦）': 'CPU Difficulty (All Solo Modes)',
  'のんびり入門': 'Casual Beginner',
  '白熱バランス': 'Balanced Challenge',
  'ガチ本気AI': 'Serious Pro AI',
  'H-1段位認定（1人プレイ専用やり込み）': 'H-1 Dan Rank (Solo Mastery)',
  '初段〜皆伝（全10段階）': '1st Dan to Kaiden (10 Tiers)',
  '勝敗・試合内容・難易度倍率で昇段': 'Rank up by wins, performance & CPU difficulty',
  '準ガチ降段保護': 'No-Demotion Floor',
  '四段以上は敗北減点あり／降段はゼロ': '4th Dan+ loses pt on defeat, never demotes',
  '認定証＆専用4称号': 'Certificate & 4 Linked Titles',
  '認定証保存・記念館＆称号装備と連動': 'Save certificate to Album & unlock 4 H-1 titles',
  '連戦ツアー＆コース': '3 / 5-Event Tour',
  '全種目標準ルールで真の総合チャンピオンを決めろ!!': 'Crown the overall champion under fair standard rules!!',
  'おはじきスマッシュ → ぐらぐらバランスタワー → ぞろぞろニセモノかくれんぼ の3種目をテンポよく連戦！全種目標準ルールで公平に競います（個別モード側の設定はそのまま保持されます）。': 'Compete across Ohajiki Smash → Wobble Tower → Clone Hide & Seek under standard rules (your solo mode settings stay saved).',
  '全5種目フル制覇ツアー': 'Full 5-Event Tour',
  'GAME 01〜05の全5ゲームをぶっ通しで戦い、最多勝利者が総合チャンピオンに輝きます！': 'Battle across all 5 minigames (GAME 01–05) back-to-back—most wins takes the overall crown!',
  'バランス型キャラが有利！': 'Balanced Poses Shine!',
  '種目ごとに活きるポーズが違うため、どの競技でもクセなく戦えるポーズや、得意種目で確実に1勝を拾う戦略がカギ！': 'Different poses excel in different events—pick an all-rounder pose or secure wins in your specialty games!',
  '段位認定＆認定証（1人用）': 'Solo Dan Rank & Certificate',
  'シングル連戦の成績で「初段〜皆伝」へ昇段!!': 'Climb from 1st Dan to supreme Kaiden in Solo GP!!',
  '試合内容で変動する累積ポイント昇段': 'Performance-Based Cumulative Rank Points',
  '1人プレイ（VS CPU）でH-1グランプリを完走すると、勝利数・総合優勝（全5種目コースが高配点）・全勝ストレート・各種目の戦いぶりボーナス×CPU難易度倍率（よわい×0.7／ふつう×1.0／つよい×1.45）で段位ptを獲得し、「初段」から最高位「皆伝」まで昇段します！': 'Finish Solo H-1 Grand Prix (vs CPU) to earn Rank Points from stage wins, championship & clean-sweep bonuses, per-game performance, and CPU difficulty (Easy x0.7 / Normal x1.0 / Hard x1.45) to rise from 1st Dan to Kaiden!',
  '準ガチ査定＆降段ゼロ保護（オンライン非干渉）': '4th Dan+ Stakes & Zero-Demotion Floor (Solo Only)',
  '三段までは総合敗北時も減点なし。四段以上では総合敗北時にポイントが少し減りますが、一度到達した段位からは絶対に降段しない安心設計です（オンライン対戦には影響しません）。': 'No point loss through 3rd Dan. At 4th Dan and above, overall defeat deducts points, but a rank floor prevents ever demoting below your achieved rank (Online matches are unaffected).',
  '豪華な段位認定証＆専用4称号と連動': 'Official Rank Certificate & 4 Exclusive Titles',
  '準備画面や完走後からいつでも「H-1段位認定証」を表示し、画像保存・SNS共有・決着スクープ記念館への保存が可能！さらに初段・五段・名人・皆伝に到達すると専用称号も解放されます。': 'Open your H-1 Rank Certificate anytime from Prep or results to download, share, or save to your Scoop Album! Reaching 1st Dan, 5th Dan, Grandmaster, and Kaiden also unlocks exclusive titles.',
  '称号コレクション＆決着スクープ記念館': 'Titles Collection & Scoop Album',
  '全40種の肩書き装備＆お気に入りスクープ24枚保存!!': 'Equip 40 titles & collect up to 24 Match Scoops!!',
  '称号コレクション（全40種・銅／銀／金／虹）': 'Titles Collection (40 Titles · 4 Rarity Tiers)',
  '連勝・各種目の神プレイ・H-1段位認定・隠し条件（6種）を達成するとユニークな称号が解放！「カスタマイズ → 称号コレクション」やオンライン待機室から装備すると、待機室の名札と決着スクープ画像3構図の肩書きに反映されます。': 'Unlock Bronze, Silver, Gold & Rainbow titles via streaks, clutch plays, Solo H-1 Ranks, and 6 secret feats! Equip them from Customize or the Waiting Room to show off on nameplates and Match Scoop images.',
  '決着スクープ画像（3構図ワンタップ切替）': 'Match Scoop Images (3 Switchable Layouts)',
  '試合後の「シェア画像」ボタンから、①号外新聞（東トイスポ） ②表彰台＆犬神家クレーター ③特番バラエティ の3構図と見出しを自由に切り替えて保存・共有・X投稿できます（顔モザイク焼き込み＆シルエット保護も完全維持）。': 'Tap "Share Card" after any match to switch between 1) Extra Newspaper, 2) Podium & Crater, and 3) Variety TV layouts with rerollable headlines (burn-in face masks & silhouette protection stay intact).',
  '決着スクープ記念館（最大24枚マイアルバム）': 'Scoop Album (Up to 24 Saved Cards)',
  '気に入った決着スクープ画像やH-1段位認定証を「記念館に保存」でゲーム内へ最大24枚コレクション！「カスタマイズ → 決着スクープ記念館」から構図別フィルタでいつでも見返し・再保存・再共有できます（無警告の自動削除は行われません）。': 'Save up to 24 favorite Match Scoops or H-1 Certificates inside your browser gallery! Browse by layout, re-download, or share anytime from Customize → Scoop Album (never auto-deletes without permission).',
  '勝利数・ステージ・CPUのつよさ（よわい／ふつう／つよい）を好みで設定してスタート。決着後は3構図の「決着スクープ画像」作成や「決着スクープ記念館」への保存、全40種の「称号コレクション」や1人用「H-1段位認定」も楽しめます！': 'Pick target wins, stage, and CPU difficulty to start! After battle, create 3-style Match Scoops, save favorites to your Scoop Album, unlock 40 Titles, and climb Solo H-1 Dan Ranks!',
  'マイキャラ・戦績・称号コレクション・H-1段位・決着スクープ記念館の画像まですべてお使いのスマホ・PCブラウザ内（ローカルストレージ／IndexedDB）のみに保存されます。キャラを別端末へ移す場合はデッキ一覧の「キャラパック保存」→「パック読込」をご利用ください。': 'Your fighters, records, 40 Titles, Solo H-1 Rank, and Scoop Album images are all stored strictly inside your local browser (localStorage / IndexedDB). Use Export / Import Pack in My Deck to transfer fighters.'
};

export const UI_EN_ATTR = {
  'HUMAN TOYBOX（ヒューマントイボックス）': 'HUMAN TOYBOX — Cutout Photo Party',
  '公式SNS': 'Official SNS',
  '公式X (@geeteru_games)': 'Official X (@geeteru_games)',
  '公式YouTube (@geeteru_games)': 'Official YouTube (@geeteru_games)',
  '決着スクープ画像プレビュー': 'Match Scoop Image Preview',
  'ゲームURLをSNSやQRで友達に紹介': 'Share game link or QR code',
  'この種目の詳しい遊び方を見る': 'View rules & controls for this game',
  'この種目の詳しい遊び方ヘルプ': 'Game rules help',
  'キャラパラメータの意味を見る': 'Learn about fighter stats',
  'キャラパラメータのヘルプ': 'Fighter stats help',
  'タップでつつく！': 'Tap to poke!',
  'プレイヤー1': 'Player 1',
  'プレイヤー2': 'Player 2',
  '2Pのネーム（最大6文字）': '2P Name (Max 6 chars)',
  'キャラ名（最大12文字・空欄なら自動命名）': 'Fighter name (max 12 chars, blank = auto)',
  '新しいキャラ名（最大12文字）': 'New fighter name (max 12 chars)',
  '4桁番号 (例: 4649)': '4-digit code (e.g. 4649)',
  '例: 邪魔ァ！！': 'e.g. Outta my way!!',
  '例: 痛ってぇ！？': 'e.g. Ouch!!',
  '例: 覚えてろよ…！': 'e.g. I will return...!',
  '設定': 'Settings',
  'スタンプ': 'Stamps',
  'ガード': 'Guard',
  '必殺SP': 'SP Move',
  '右利き／左利き切替': 'Switch Left / Right Hand',
  '決着スクープ画像の使い方を見る': 'View Match Scoop guide',
  '決着スクープ画像のヘルプ': 'Match Scoop help',
  '称号コレクションの使い方を見る': 'View Titles Collection guide',
  '称号コレクションのヘルプ': 'Titles Collection help',
  '決着スクープ記念館の使い方を見る': 'View Scoop Album guide',
  '決着スクープ記念館のヘルプ': 'Scoop Album help',
  'H-1段位認定・認定証の仕組みを見る': 'View H-1 Rank & Certificate guide',
  'H-1段位認定証のヘルプ': 'H-1 Certificate help'
};

// ガイド大カテゴリ（全12）＆小項目（全32）の英語タイトル完全マップ
export const GUIDE_EN_TITLES = {
  // Categories (12)
  getting_started: 'Getting Started',
  params: 'Stats & 4 Types',
  game01: 'GAME 01 Ohajiki Smash',
  game02: 'GAME 02 Wobble Tower',
  game03: 'GAME 03 Slapstick 1v1',
  game04: 'GAME 04 Panic Obstacle Run',
  game05: 'GAME 05 Clone Hide & Seek',
  grandprix: 'PARTY GP H-1 Grand Prix',
  customize: 'Fighter Creator & Deck',
  settings: 'Settings',
  safety: 'Safety & Privacy',
  faq: 'FAQ',
  // Topics (32)
  intro_flow: 'Basic Flow (3 Steps)',
  play_modes: 'Game Modes',
  params_overview: 'Pose & 4 Stat Types',
  g1_hud: 'Battle Screen HUD',
  g1_controls: 'Controls',
  g1_bank: 'BANK HIT! & Break/Drop Alerts',
  g1_sp: '4-Type SP Shots',
  g1_items: 'Items, Traps & Walls',
  g1_rules: 'Stages, Rules & Sudden Death',
  g2_hud: 'Battle Screen HUD',
  g2_controls: 'Controls',
  g2_rules: 'Pedestals, Wind & Random Drop',
  g3_hud: 'Battle Screen HUD',
  g3_controls: 'Controls',
  g3_triangle: 'Rock-Paper-Scissors & Tech',
  g3_custom: '6 Move Poses & Touch Layout',
  g4_hud: 'Battle Screen HUD',
  g4_controls: 'Controls',
  g4_tips: 'Obstacles, Courses & Lives',
  g5_hud: 'Battle Screen HUD',
  g5_controls: 'Controls',
  g5_tips: 'Fake Disguises & Roster Rules',
  gp_overview: '3 / 5-Event Tour & Courses',
  gp_dan_rank: 'Solo Dan Rank & Certificate',
  cust_cutout: 'AI Cutout & Photo Studio',
  cust_hurt_poses: 'Funny Face & 6 Move Poses',
  cust_profile_pack: 'Profile, Packs & Stamps',
  cust_titles_album: 'Titles (40) & Scoop Album',
  set_audio_battle: 'Audio & In-Match Menu',
  set_accessibility: 'Accessibility Options',
  safe_mosaic: 'Burn-In AI Face Mask',
  safe_privacy: 'Local Storage, NSFW & Safe Mode',
  faq_qa: 'Common Questions',
  faq_credits: 'Credits & Licenses'
};

// 動的テキスト（ルール要約・バッジ・バトルバナー等）のパターン翻訳
export function translateDynamicText(str) {
  if (!isEn() || typeof str !== 'string' || !str) return str;
  const trimmed = str.trim();
  if (UI_EN_EXACT[trimmed]) return UI_EN_EXACT[trimmed];

  let out = str;
  // 共通トークン置換
  const pairs = [
    ['おはじきスマッシュ', 'Ohajiki Smash'],
    ['ぐらぐらバランスタワー', 'Wobble Tower'],
    ['ぼこすかタイマンバトル', 'Slapstick 1v1'],
    ['ドキドキしょうがいパニック', 'Panic Obstacle Run'],
    ['ぞろぞろニセモノかくれんぼ', 'Clone Hide & Seek'],
    ['H-1グランプリ', 'H-1 Grand Prix'],
    ['標準土俵', 'Classic'],
    ['ツルツル氷の床', 'Ice Floor'],
    ['ゴツゴツ石の床', 'Stone Floor'],
    ['標準台座', 'Standard'],
    ['極細台座', 'Narrow'],
    ['シーソー台座', 'Seesaw'],
    ['通常サイズ', 'Normal'],
    ['ミニキャラ', 'Mini'],
    ['デカキャラ', 'Giant'],
    ['無風', 'No Wind'],
    ['6体目〜強風', 'Wind@6th'],
    ['開幕から強風', 'Storm'],
    ['標準アリーナ', 'Classic'],
    ['ツルツル氷', 'Ice'],
    ['シルエット祭り', 'Wall Rush'],
    ['ハードル＆サメ', 'Hurdle & Shark'],
    ['ミックス', 'Mix'],
    ['厳選3種目ツアー', '3-Event Tour'],
    ['全5種目フル制覇！', 'Full 5-Event Tour'],
    ['CPU:よわい', 'CPU:Easy'],
    ['CPU:ふつう', 'CPU:Normal'],
    ['CPU:つよい', 'CPU:Hard'],
    ['無制限', 'No Limit'],
    ['プレイヤー1', 'Player 1'],
    ['プレイヤー2', 'Player 2'],
    ['必殺：メテオ粉砕', 'SP: Meteor Smash'],
    ['必殺：横綱ヨロイ', 'SP: Iron Armor'],
    ['必殺：音速バウンド', 'SP: Sonic Bounce'],
    ['必殺：大回転スイング', 'SP: Giant Swing'],
    ['必殺：', 'SP: '],
    ['タイプ：', 'Type: '],
    ['🏆 段位：初段', '🏆 Rank: 1st Dan'],
    ['🏆 段位：二段', '🏆 Rank: 2nd Dan'],
    ['🏆 段位：三段', '🏆 Rank: 3rd Dan'],
    ['🏆 段位：四段', '🏆 Rank: 4th Dan'],
    ['🏆 段位：五段', '🏆 Rank: 5th Dan'],
    ['🏆 段位：師範', '🏆 Rank: Master'],
    ['🏆 段位：名人', '🏆 Rank: Grandmaster'],
    ['🏆 段位：達人', '🏆 Rank: Virtuoso'],
    ['🏆 段位：皆伝', '🏆 Rank: Kaiden']
  ];
  for (const [jp, en] of pairs) {
    if (out.includes(jp)) out = out.split(jp).join(en);
  }
  out = out
    .replace(/★(\d+)勝/g, '★$1W')
    .replace(/(\d+)本先取/g, 'FT$1')
    .replace(/1本勝負/g, 'FT1')
    .replace(/罠:(\d+)個/g, 'Traps:$1')
    .replace(/約(\d+)分/g, '~$1m')
    .replace(/(\d+)秒/g, '$1s')
    .replace(/(\d+)\s*\/\s*(\d+)体\s*選択中/g, '$1 / $2 Selected')
    .replace(/選択中：(\d+)\s*\/\s*(\d+)体/g, 'Selected: $1 / $2')
    .replace(/(\d+)\s*\/\s*(\d+)文字/g, '$1 / $2 chars')
    .replace(/必殺SP\s*(\d+)%/g, 'SP $1%')
    .replace(/試合時間\s*/g, 'Time ')
    .replace(/自己ベスト\s*/g, 'Best ');
  return out;
}

// 元の日本語テキストを WeakMap に退避して無劣化の JA ⇄ EN 切替を実現
const originalTextMap = new WeakMap();
const originalAttrMap = new WeakMap();

function translateTextNode(node) {
  const cur = node.nodeValue;
  if (!cur || !cur.trim()) return;
  if (!originalTextMap.has(node)) {
    // 日本語（かな・漢字・全角記号）を含むノードのみ対象として記憶
    if (!/[\u3000-\u303f\u3040-\u30ff\u4e00-\u9faf\uff00-\uffef]/.test(cur)) return;
    originalTextMap.set(node, cur);
  }
  const ja = originalTextMap.get(node);
  if (currentLang === 'ja') {
    if (node.nodeValue !== ja) node.nodeValue = ja;
    return;
  }
  const leading = ja.match(/^\s*/)?.[0] || '';
  const trailing = ja.match(/\s*$/)?.[0] || '';
  const core = ja.replace(/\s+/g, ' ').trim();
  const hasExact = Object.prototype.hasOwnProperty.call(UI_EN_EXACT, core);
  const translated = hasExact ? UI_EN_EXACT[core] : (core !== translateDynamicText(core) ? translateDynamicText(core) : null);
  if (translated !== null && translated !== undefined) {
    const nextVal = leading + translated + trailing;
    if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
  }
}

function translateElementAttrs(el) {
  const attrs = ['placeholder', 'title', 'aria-label'];
  for (const attr of attrs) {
    if (!el.hasAttribute(attr)) continue;
    let store = originalAttrMap.get(el);
    if (!store) {
      store = {};
      originalAttrMap.set(el, store);
    }
    if (!(attr in store)) {
      const val = el.getAttribute(attr) || '';
      if (!/[\u3040-\u30ff\u4e00-\u9faf]/.test(val)) continue;
      store[attr] = val;
    }
    const ja = store[attr];
    if (currentLang === 'ja') {
      if (el.getAttribute(attr) !== ja) el.setAttribute(attr, ja);
    } else {
      const en = UI_EN_ATTR[ja] || UI_EN_EXACT[ja] || translateDynamicText(ja);
      if (en && el.getAttribute(attr) !== en) el.setAttribute(attr, en);
    }
  }
}

/**
 * 指定ルート配下の静的HTMLテキスト・属性を現在の言語へ一括反映する
 */
export function applyDomTranslations(root = (typeof document !== 'undefined' ? document.body : null)) {
  if (!root || typeof document === 'undefined') return;

  // <html lang> / <body data-lang> / <title> 同期
  document.documentElement.lang = currentLang;
  if (document.body) {
    document.body.dataset.lang = currentLang;
  }
  document.title = currentLang === 'en'
    ? 'HUMAN TOYBOX — Cutout Photo Physics Party!'
    : 'HUMAN TOYBOX（ヒューマントイボックス）｜実写ポーズ切り抜きパーティ大乱闘！';

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-i18n-ignore="1"]')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = walker.nextNode())) {
    translateTextNode(n);
  }

  const allEls = root.querySelectorAll ? root.querySelectorAll('[placeholder],[title],[aria-label]') : [];
  for (const el of allEls) {
    if (el.closest('[data-i18n-ignore="1"]')) continue;
    translateElementAttrs(el);
  }

  // privacy.html リンクを現在言語（?lang=en / JA）へ同期
  const legalLinks = root.querySelectorAll ? root.querySelectorAll('a[href^="/privacy.html"]') : [];
  for (const a of legalLinks) {
    const rawHref = a.getAttribute('href') || '/privacy.html';
    const hashIdx = rawHref.indexOf('#');
    const hashPart = hashIdx >= 0 ? rawHref.slice(hashIdx) : '';
    const nextHref = currentLang === 'en' ? `/privacy.html?lang=en${hashPart}` : `/privacy.html${hashPart}`;
    if (a.getAttribute('href') !== nextHref) a.setAttribute('href', nextHref);
  }

  syncLanguageToggleButtons();
}

export function syncLanguageToggleButtons() {
  if (typeof document === 'undefined') return;
  const titleBtn = document.getElementById('btn-title-lang');
  if (titleBtn) {
    const sp = titleBtn.querySelector('span');
    if (sp) sp.textContent = currentLang === 'en' ? '日本語' : 'EN';
    titleBtn.title = currentLang === 'en' ? '日本語に切替' : 'Switch to English';
  }
  const btnJa = document.getElementById('btn-lang-ja');
  const btnEn = document.getElementById('btn-lang-en');
  if (btnJa) btnJa.classList.toggle('active-tool', currentLang === 'ja');
  if (btnEn) btnEn.classList.toggle('active-tool', currentLang === 'en');
}

export function setLang(nextLang, { persist = true } = {}) {
  const normalized = nextLang === 'en' ? 'en' : 'ja';
  const changed = normalized !== currentLang;
  currentLang = normalized;
  if (persist) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, currentLang);
    } catch (_) {}
  }
  applyDomTranslations();
  if (changed) {
    langListeners.forEach((fn) => {
      try { fn(currentLang); } catch (_) {}
    });
  }
  return currentLang;
}
