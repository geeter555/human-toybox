// HUMAN TOYBOX 遊び方ガイド・ヘルプ（v16.1 3段階ドリルダウン＋個別実物素材図鑑＋コールアウト操作図解）
// 12大カテゴリ（全見出し1行・番号なし） → プルダウン小項目一覧 → 1トピック集中リッチ詳細ページ

export const GUIDE_CATEGORIES = [
  {
    id: 'getting_started',
    title: 'はじめに',
    accent: '#0ea5e9',
    topics: [
      {
        id: 'intro_flow',
        title: '遊び方の基本',
        headline: '撮った全身ポーズがそのまま大暴れ!!',
        image: '/assets/guide/ref_lobby.jpg',
        imageAlt: 'HUMAN TOYBOX ロビー画面（シングル・マルチ・全5種目＋H-1グランプリ）',
        cards: [
          { title: 'STEP 1：マイキャラを用意（すぐ遊べる！）', text: '初期プリセット4体（全6技ポーズ＆変顔登録済）が入っているため、登録ゼロでも0秒で対戦OK！ロビー「キャラを作る」から自分の写真やVTuber透過PNGも追加できます。', tone: 'sky' },
          { title: 'STEP 2：遊び方＆種目を選ぶ', text: 'ロビーで「シングルプレイ（CPU対戦）」または「オンライン対戦（4桁ルーム）」を選び、全5種目またはH-1グランプリをタップ！', tone: 'amber' },
          { title: 'STEP 3：ルール調整してバトル開始！', text: '勝利数・ステージ・CPUのつよさ（よわい／ふつう／つよい）を好みで設定してスタート。決着後は3構図の「決着スクープ画像」作成や「決着スクープ記念館」への保存、全40種の「称号コレクション」や1人用「H-1段位認定」も楽しめます！', tone: 'pink' }
        ]
      },
      {
        id: 'play_modes',
        title: '対戦モード',
        headline: '1人CPU戦も、離れた友達とのオンライン対戦も即スタート!!',
        image: '/assets/guide/ref_prep_rules.jpg',
        imageAlt: '準備画面（ルール設定・CPUのつよさ・キャラ選択）',
        cards: [
          { title: 'シングルプレイ（CPU対戦）', text: 'CPUの強さを「よわい（入門）」「ふつう（白熱）」「つよい（ガチAI）」の3段階からいつでも変更できます（自動保存）。', tone: 'sky' },
          { title: 'オンライン4桁ルーム対戦（ホスト専権）', text: 'ワンタップ招待リンクや4桁番号だけで離れた友達と全5種目のオンライン対戦が可能！部屋を作ったホスト（1P）が種目・ルール選択と開始を行い、ゲスト（2P）はキャラを選んで「準備OK！」を押して待つ安心設計。初回合流はシルエット保護が標準ONです。', tone: 'purple' }
        ]
      }
    ]
  },
  {
    id: 'params',
    title: '能力値とタイプ',
    accent: '#f59e0b',
    topics: [
      {
        id: 'params_overview',
        title: 'ポーズと4タイプ能力値',
        headline: 'ポーズの形がそのまま4タイプ能力値＆必殺SPに!!',
        image: '/assets/guide/diag_params_4types.jpg',
        imageAlt: 'ポーズと4タイプ能力値・必殺SP図解',
        itemGroups: [
          {
            heading: '4タイプ能力値（合計270ptトレードオフ計算）',
            accent: '#f59e0b',
            items: [
              { img: '/assets/starters/starter_power.png', title: 'POWER（吹き飛ばし・攻撃力）', text: '横蹴り・仁王立ち等で上昇。おはじき吹っ飛び力＆タイマン攻撃ダメージが最強クラス！', tone: 'pink' },
              { img: '/assets/starters/starter_weight.png', title: 'WEIGHT（重さ・踏ん張り）', text: '四股踏み・しゃがみ姿勢で上昇。吹っ飛びにくく、タイマンでは最大体力＆ガード性能がアップ！', tone: 'amber' },
              { img: '/assets/starters/starter_speed.png', title: 'SPEED（初速・機動力）', text: '直立・スリム姿勢で上昇。おはじき初速と壁反射、タイマンの技発生の速さがトップクラス！', tone: 'sky' },
              { img: '/assets/starters/starter_roll.png', title: 'ROLL（回転力・暴れ性能）', text: '大の字・バンザイ姿勢で上昇。激突時の回転吹き飛ばし＆タワーでの手足引っ掛けが強み！', tone: 'purple' }
            ]
          }
        ]
      }
    ]
  },
  {
    id: 'game01',
    title: 'GAME 01 おはじきスマッシュ',
    accent: '#0096ff',
    topics: [
      {
        id: 'g1_hud',
        title: 'バトル画面の見方',
        headline: 'ゲージ・反射予測・ギミックを1秒チェック!!',
        image: '/assets/guide/hud_ohajiki.jpg',
        imageAlt: 'GAME 01 おはじきスマッシュ バトル画面表示',
        numbered: [
          ['プレイヤー情報＆勝利★／SPゲージ', 'プロフィール画像・名前・勝利★数と必殺SPゲージ％を表示。100%で右下SPボタンが発光！'],
          ['ラウンド表示', '現在のラウンド数を表示します。'],
          ['吹っ飛びダメージ％', '溜まるほど激突時に大きく吹っ飛び、場外KOしやすくなります（勝者は次Rへ50%引継ぎ）。'],
          ['反射対象ハイライト＆壁破壊／落下予測', '狙った先の壁・バンパー・柱・角ポールが発光！壁破壊時は「壁破壊!」、穴落下時は「落下キケン!」で警告。'],
          ['引っ張りパワー＆2バウンド軌道ガイド', '画面どこでも引っ張って狙い、元位置へ戻すとキャンセル。反射後はゴールド／2バウンド目はピンク点線！'],
          ['ランダム罠ギミック＆クッション壁', '星バンパー・もち床・ルーレット・ハリセン・ミニ柱を活用。外周の壁はヒビ→破壊→5ターン後に修復。']
        ]
      },
      {
        id: 'g1_controls',
        title: '操作方法',
        headline: '画面どこでも引っ張って弾くだけ!!',
        ctrlGame: 'ohajiki',
        controls: {
          touch: [
            ['画面ドラッグ→離す', '発射（強さ＆角度調整）'],
            ['元の位置へ戻す', 'ショットをキャンセル'],
            ['右下 SPボタン', '必殺SP ON / OFF 切替']
          ],
          mouse: [
            ['左ドラッグ→離す', '発射（強さ＆角度調整）'],
            ['元の位置へ戻す', 'ショットをキャンセル'],
            ['SPボタンクリック', '必殺SP ON / OFF 切替']
          ],
          key: [
            ['Space', '必殺SP ON / OFF 切替'],
            ['マウス左ドラッグ', '引っ張り発射・角度調整']
          ]
        }
      },
      {
        id: 'g1_bank',
        title: 'BANK HIT! ＆ 壁破壊・落下予測',
        headline: '壁反射で BANK HIT!! ＆ 危険を先読み!!',
        image: '/assets/guide/diag_ohajiki_bank.jpg',
        imageAlt: '反射ハイライト・壁破壊・落下キケン予測の3パターン比較',
        cards: [
          { title: '★ BANK HIT! / ★★ DOUBLE BANK!', text: '敵に当たる前に壁・星バンパー・ミニ柱・角ポールへ反射すると（最大2回）軽めピンボール再加速！そのまま敵へ直撃すると威力+12〜22%・吹っ飛び+10〜18%・SP+4〜8%の豪華ボーナス！', tone: 'amber' },
          { title: 'オレンジ赤強調 ＝ 「壁破壊!」予告', text: 'ヒビ壁（HP1）へのショットや高ダメージ強ショット・必殺技など、この1発で壁が割れる軌道はオレンジ赤発光＋「壁破壊!」で事前表示されます。', tone: 'orange' },
          { title: '赤アーク＆矢印 ＝ 「落下キケン!」予告', text: 'すでに開いた穴から自分が場外へ落ちてしまう危険軌道は赤アーク＆外向き矢印で即警告！そのまま元位置へ戻せばキャンセルできます。', tone: 'pink' }
        ]
      },
      {
        id: 'g1_sp',
        title: '4タイプ必殺SP',
        headline: 'ゲージ100%で回数無制限・タイプ別必殺!!',
        image: '/assets/guide/diag_params_4types.jpg',
        imageAlt: '4タイプ必殺SP一覧',
        itemGroups: [
          {
            heading: 'タイプ別 必殺SPショット（全4種）',
            accent: '#0096ff',
            items: [
              { img: '/assets/starters/starter_power.png', title: 'POWER：メテオ粉砕', text: '途中のギミック・ポール・壁をすべて粉砕！42%以上の相手は壁ごとブチ抜きKO！', tone: 'pink' },
              { img: '/assets/starters/starter_weight.png', title: 'WEIGHT：横綱ヨロイ', text: '発動すると次の相手ターン終了まで金剛アーマーON！受けるダメージ＆吹っ飛びを35%へ軽減。', tone: 'amber' },
              { img: '/assets/starters/starter_speed.png', title: 'SPEED：ミラージュ反射', text: '全タイプ最速＆壁を2回まで割らずに鏡面反射（2回反射ガイド表示）！反射数に応じ44/38/34%以上で貫通KO！', tone: 'sky' },
              { img: '/assets/starters/starter_roll.png', title: 'ROLL：大回転スイング', text: '当たった相手を1.2秒以上グルグル振り回し、射程内の開いた穴（またはヒビ壁）へぶん投げ！', tone: 'purple' }
            ]
          }
        ]
      },
      {
        id: 'g1_items',
        title: 'アイテム＆罠ギミック',
        headline: '全5アイテム＆全5罠ギミックを完全攻略!!',
        itemGroups: [
          {
            heading: 'アイテム一覧（全5種・必殺通過中でも取得OK）',
            accent: '#10b981',
            items: [
              { img: '/assets/props/ohajiki/item_big.png', title: 'どすこい太り', text: '3ターンの間まるく太り、ぶつかった時の跳ね返り・吹っ飛びが大幅に減少！', tone: 'orange' },
              { img: '/assets/props/ohajiki/item_turbo.png', title: '超スピード', text: '次の発射スピードが爆速アップ！一気に相手を弾き飛ばす大チャンス。', tone: 'sky' },
              { img: '/assets/props/ohajiki/item_bunshin.png', title: '分身の術', text: '本体とそっくりな分身を1体召喚！分身が場外へ落ちても負けになりません。', tone: 'purple' },
              { img: '/assets/props/ohajiki/item_heal.png', title: '回復（-35%）', text: '溜まった吹っ飛びダメージ％を一気に35%回復！ピンチからの立て直しに最適。', tone: 'emerald' },
              { img: '/assets/props/ohajiki/item_sp_max.png', title: 'SP MAX（超レア）', text: '出現率が低いレアアイテム。拾った瞬間に必殺SPゲージが100%満タン！', tone: 'amber' }
            ]
          },
          {
            heading: 'ステージ罠ギミック一覧（全5種）',
            accent: '#0096ff',
            items: [
              { img: '/assets/props/ohajiki/trap_star_bumper.png', title: '星バンパー', text: '当たると強く跳ね返る弾性バンパー。反射直撃で BANK HIT! ボーナス対象！', tone: 'amber' },
              { img: '/assets/props/ohajiki/trap_mini_pillar.png', title: 'ミニ支柱', text: '軌道を鋭く曲げる小型反射ポール。 BANK HIT! の角度づくりに活用しよう。', tone: 'sky' },
              { img: '/assets/props/ohajiki/trap_mochi_pad.png', title: 'ネバネバもちもち床', text: '踏むと強烈にブレーキがかかる罠床（必殺SP発動中は影響を受けず貫通！）。', tone: 'pink' },
              { img: '/assets/guide/icon_roulette.png', title: 'ルーレットマス', text: '乗ると2周ゆっくり回ったあと、止まった矢印の方向へ高速射出！', tone: 'purple' },
              { img: '/assets/props/ohajiki/trap_harisen.png', title: '巨大ハリセン', text: '近づくと自動でスパーン！と反撃して相手も自分も弾き飛ばす。', tone: 'orange' }
            ]
          },
          {
            heading: '外周クッション壁＆角ポール（3種）',
            accent: '#64748b',
            items: [
              { img: '/assets/stage/ohajiki/wall_intact.png', title: '無傷クッション壁', text: '安全に跳ね返して BANK HIT! を狙える外周壁。強打でヒビが入ります。', tone: 'sky' },
              { img: '/assets/stage/ohajiki/wall_cracked.png', title: 'ヒビ壁（あと1発で崩壊）', text: '次の強ショットや必殺でボロノイ破片になって崩壊（5ターン後に自動修復）。', tone: 'orange' },
              { img: '/assets/stage/ohajiki/corner_post.png', title: '8つの角ポール', text: '壁と壁の継ぎ目にある小型反射柱。BANK HIT! 反射対象です。', tone: 'slate' }
            ]
          }
        ]
      },
      {
        id: 'g1_rules',
        title: 'ステージ・ルール＆サドンデス',
        headline: '3種ステージ・負けた側先攻＆20手サドンデス!!',
        image: '/assets/guide/ref_prep_rules.jpg',
        imageAlt: 'おはじきスマッシュ ルール・ステージ設定画面',
        itemGroups: [
          {
            heading: '選べるステージ（全3種）',
            accent: '#0096ff',
            items: [
              { img: '/assets/stage/ohajiki/floor_standard.jpg', title: '標準土俵', text: '王道バランス床。初めて遊ぶ時やガチ対戦の基準ステージ！', tone: 'amber' },
              { img: '/assets/stage/ohajiki/floor_ice.jpg', title: 'ツルツル氷の床', text: '超スリップ滑走ステージ！一度吹っ飛ぶと止まりにくく超ロングKOが続出。', tone: 'sky' },
              { img: '/assets/stage/ohajiki/floor_stone.jpg', title: 'ゴツゴツ石の床', text: '重摩擦・低速戦ステージ。近距離パワー勝負＆緻密なポジショニングが熱い！', tone: 'slate' }
            ]
          }
        ],
        cards: [
          { title: '先攻ルール＆ダメージ％半減引継ぎ', text: '開幕は3Dコイントスで決定。2R目以降は通常KO・自爆・反動落ちを問わず、常に直前に落ちた（負けた）側が0%復活＆先攻！勝った側はダメージ％を50%だけ引き継ぎます。', tone: 'sky' },
          { title: 'サドンデス（20ショット経過）', text: '20ショット（各自10手）経過すると全クッション壁が崩壊し、外周リングが縮むサドンデスへ突入！（残り5ターン以下で画面に警告表示）', tone: 'pink' }
        ]
      }
    ]
  },
  {
    id: 'game02',
    title: 'GAME 02 ぐらぐらバランスタワー',
    accent: '#f97316',
    topics: [
      {
        id: 'g2_hud',
        title: 'バトル画面の見方',
        headline: '重心マークと着地ガイドを見極めろ!!',
        image: '/assets/guide/hud_bridge.jpg',
        imageAlt: 'GAME 02 ぐらぐらバランスタワー バトル画面表示',
        numbered: [
          ['プレイヤーHUD＆操作中表示', '「▶ 操作中」が淡く点滅している側が現在の手番です（コイントス完了後に先攻決定）。'],
          ['積み上げ数・到達高さ＆持ち時間', '現在積まれている体数と高さ(m)、残り持ち時間タイマー（残り5秒は赤警告）を表示。'],
          ['落下キャラ・重心マーク＆着地ガイド', '体の中央の丸が物理重心、水色の点線が真下の着地位置目安です。'],
          ['全体図ミニマップ（タップ切替）', '高く積まれて土台が見えなくなったらタップで「全体固定／通常」カメラを切替！'],
          ['高さ目盛り＆リアクションスタンプ', '左端に2m刻みの高さ基準、左下に透過スタンプボタンを配置。'],
          ['投下＆15°左右回転ボタン', '横ドラッグで位置決め → ↺/↻で15°回転 →「キャラを投下！」で安全に落下。']
        ]
      },
      {
        id: 'g2_controls',
        title: '操作方法',
        headline: '横ドラッグ＆15°回転でパズルのように積め!!',
        ctrlGame: 'bridge',
        controls: {
          touch: [
            ['横ドラッグ', '落下位置を左右調整'],
            ['画面タップ / ↺・↻', '15°左右回転'],
            ['「キャラを投下！」', '安全にキャラを落下'],
            ['右下 全体図マップ', '全体固定／通常カメラ切替']
          ],
          mouse: [
            ['左ドラッグ', '落下位置を左右調整'],
            ['左/右クリック・ホイール', '15°左右回転'],
            ['投下ボタンクリック', 'キャラを落下'],
            ['全体図クリック', '全体固定／通常カメラ切替']
          ],
          key: [
            ['A / D・← / →', '落下位置を左右移動'],
            ['Q / E・W / S・↑ / ↓', '15°左右回転'],
            ['Space / Enter', 'キャラを投下'],
            ['Z', '全体図カメラ固定切替']
          ]
        }
      },
      {
        id: 'g2_rules',
        title: '台座・ルール＆ランダム選出',
        headline: '写真のシルエットそのままのリアル重心物理!!',
        itemGroups: [
          {
            heading: '選べる台座（全3種）',
            accent: '#f97316',
            items: [
              { img: '/assets/stage/tower/pedestal_standard.png', title: '標準台座', text: '王道バランス幅の安定台座。高層タワー記録を狙うならコレ！', tone: 'amber' },
              { img: '/assets/stage/tower/pedestal_narrow.png', title: '極細台座', text: '土台が細く1手目からスリル満点！手足を噛み合わせるテクが試される。', tone: 'pink' },
              { img: '/assets/stage/tower/pedestal_seesaw.png', title: 'シーソー台座', text: '左右の重量バランスでグラグラ傾く！対称に積むか一気に崩すか心理戦！', tone: 'sky' }
            ]
          }
        ],
        cards: [
          { title: '出場メンバー選出＆完全ランダム降下', text: '準備画面で選んだ1〜5体（または「ALLおまかせ」全キャラ）から、完全ランダム（同じキャラが連続することもあり）で交互に降ってきます！', tone: 'amber' },
          { title: 'サイズ・強風・持ち時間オプション', text: 'サイズ（ミニ／通常／デカ）・強風（無風／6体目〜強風／開幕から嵐）・持ち時間（20秒／30秒／無制限）を自在に設定できます。', tone: 'slate' }
        ]
      }
    ]
  },
  {
    id: 'game03',
    title: 'GAME 03 ぼこすかタイマンバトル',
    accent: '#ec4899',
    topics: [
      {
        id: 'g3_hud',
        title: 'バトル画面の見方',
        headline: 'HP・SP・3ボタンの読み合いでK.O.せよ!!',
        image: '/assets/guide/hud_ragdoll.jpg',
        imageAlt: 'GAME 03 ぼこすかタイマンバトル バトル画面表示',
        numbered: [
          ['プレイヤー情報・HP＆SPゲージ・タイプ', '緑バーが残体力HP、下段バーがSPゲージ、枠下にタイプを表示。HP25%以下でピンチRAGE発動！'],
          ['ラウンド数＆設定ボタン（⚙）', '中央にラウンド数と設定を集約。ボタンの位置・大きさ・透過度もここから調整できます。'],
          ['ガードボタン（長押し完全持続）', '押している間ずっとガード！弱攻撃を0ダメ完封、直前入力でジャスト反撃、空中打ち上げ時は即受身（TECH!）。'],
          ['SP必殺ボタン', 'ゲージ100%で発光！タイプ別のド派手な必殺技がカットイン付きで炸裂します。'],
          ['弱ボタン（単押し3連／長押し離し跳びアッパー）', '最速の3連パンチ。長押し離しで地上投げを回避して打ち上げる跳びアッパー！'],
          ['強ボタン（単押しキック／長押し離し投げ）', '強キックは2発でガード破壊（2.5秒ピヨリ）！長押し離しはガードを崩す強投げ！']
        ]
      },
      {
        id: 'g3_controls',
        title: '操作方法',
        headline: '左手ガード×右手攻撃の本格格ゲー操作!!',
        ctrlGame: 'ragdoll',
        controls: {
          touch: [
            ['左手：守（長押し）', '完全持続ガード / 空中受身TECH!'],
            ['右手：弱（単押し）', '最速3連パンチ'],
            ['右手：弱（長押し離し）', '跳びアッパー（投げ回避＆打ち上げ）'],
            ['右手：強（単押し）', '強キック（2発でガード破壊）'],
            ['右手：強（長押し離し）', '強投げ（ガード崩し）'],
            ['右手：SP', 'ゲージ100%でタイプ別必殺技']
          ],
          mouse: [
            ['各丸ボタンクリック', '弱パンチ / 強キック / SP必殺'],
            ['各丸ボタン長押し', '持続ガード / 跳びアッパー / 強投げ']
          ],
          key: [
            ['A / J（短押し）', '弱3連パンチ'],
            ['A / J（長押し離し）', '跳びアッパー（溜め必須）'],
            ['S / K（短押し）', '強キック'],
            ['S / K（長押し離し）', '強投げ（溜め必須）'],
            ['D / L（長押し）', '持続ガード / 空中受身TECH!'],
            ['Space / Enter', 'SP必殺技']
          ]
        }
      },
      {
        id: 'g3_triangle',
        title: '3すくみ・技＆受身TECH!',
        headline: '弱・投げ・ガードの読み合いを制せよ!!',
        image: '/assets/guide/diag_ragdoll_triangle.jpg',
        imageAlt: 'ぼこすかタイマンバトル 3すくみ＆強キック・跳びアッパー・受身相関図',
        itemGroups: [
          {
            heading: '全5アクション＆受身性能',
            accent: '#ec4899',
            items: [
              { img: '/assets/icons/ragdoll/punch.png', title: '弱3連パンチ', text: '最速発生で強キックや投げの予備動作を潰す！1撃目ヒットで3連まで連続ヒット。', tone: 'amber' },
              { img: '/assets/icons/ragdoll/upper.png', title: '跳びアッパー（弱長押し）', text: '地上投げを飛び越えて打ち上げ！命中後は強キック空中追撃(+20%)が繋がる。', tone: 'orange' },
              { img: '/assets/icons/ragdoll/kick.png', title: '強キック', text: '2発でガード破壊（2.5秒ピヨリスタン！）＆強投げにも競り勝つ主力打撃。', tone: 'pink' },
              { img: '/assets/icons/ragdoll/throw.png', title: '強投げ（強長押し）', text: 'ガードを貫通して豪快に投げ飛ばす！固まる相手を崩す切り札。', tone: 'purple' },
              { img: '/assets/icons/ragdoll/guard.png', title: '持続ガード＆受身TECH!', text: '弱を0ダメ完封・直前220msでジャスト反撃！空中打ち上げ時は連打で即受身（TECH!）。', tone: 'sky' }
            ]
          }
        ]
      },
      {
        id: 'g3_custom',
        title: '6技ポーズ・ボタン配置・設定',
        headline: '配置編集＆選べるアリーナで自分仕様に!!',
        image: '/assets/guide/ref_ragdoll_layout.jpg',
        imageAlt: 'ぼこすかタイマンバトル ボタン配置カスタム画面',
        itemGroups: [
          {
            heading: '選べるバトルアリーナ（全2種）',
            accent: '#ec4899',
            items: [
              { img: '/assets/stage/ragdoll/bg_ragdoll_arena.jpg', title: '標準アリーナ', text: '王道タイマン会場。ステップと間合い管理が素直に決まる！', tone: 'amber' },
              { img: '/assets/stage/ragdoll/bg_ragdoll_ice.jpg', title: 'ツルツル氷アリーナ', text: '足元が滑る超スリップ格闘！距離感が大きく変わる変則バトル。', tone: 'sky' }
            ]
          }
        ],
        cards: [
          { title: '専用6技ポーズ登録（マイキャラデッキ）', text: '「弱・強・ガード・弱タメ・強タメ・SP必殺」の全6枠に自分の実写ポーズを登録可能！試合中＆SPカットインで炸裂します。', tone: 'purple' },
          { title: '透過丸ボタンの自由配置＆勝利条件', text: '設定画面の「配置編集」から4つの丸ボタン位置・大きさ・透過度をドラッグ調整！勝利条件は1本勝負／2本先取／3本先取から選択OK。', tone: 'sky' }
        ]
      }
    ]
  },
  {
    id: 'game04',
    title: 'GAME 04 ドキドキしょうがいパニック',
    accent: '#8b5cf6',
    topics: [
      {
        id: 'g4_hud',
        title: 'バトル画面の見方',
        headline: '迫る立体カベとサメをかわし続けろ!!',
        image: '/assets/guide/hud_wallhole.jpg',
        imageAlt: 'GAME 04 ドキドキしょうがいパニック バトル画面表示',
        numbered: [
          ['プレイヤーHUD＆残ライフ（♡）', 'ミスでプールへ落ちると♡減少。先に設定ライフを使い切った方が負けの無限耐久サバイバル！'],
          ['通過WALLカウンター', '何本目の障害物かを表示。5回成功ごとにスピードが段階アップします！'],
          ['トイブロック・トンネル＆迫る3D障害物', 'ツイン実写シルエット・地上/天井四角穴・床貫通斜めゲート・2連ハードル・サメが出現（後ろに罠がある壁は透けます）。'],
          ['ランウェイ操作（横ドラッグ＋タップジャンプ）', '木製デッキ上で横ドラッグして位置合わせ、軽くタップしてハードルやサメをジャンプ回避！'],
          ['双方向45°回転ボタン', '↺左45°／右45°↻でシルエット穴や斜めゲートにピタッとフィット（スマホは左端「⇄」で利き手切替OK）。'],
          ['スタンプ＆設定ボタン', '右下でリアクションスタンプ、右上から設定メニューを開けます。']
        ]
      },
      {
        id: 'g4_controls',
        title: '操作方法',
        headline: '横ドラッグ・画面タップ・45°回転の直感操作!!',
        ctrlGame: 'wallhole',
        controls: {
          touch: [
            ['横ドラッグ', '左右レーン移動（誤ジャンプ防止付）'],
            ['画面タップ', 'ジャンプ（着地120ms先行入力付）'],
            ['↺ / ↻ ボタン', '45°左右回転'],
            ['左端 ⇄ ボタン', '右利き／左利きレイアウト反転']
          ],
          mouse: [
            ['左ドラッグ', '左右レーン移動'],
            ['左クリック', 'ジャンプ'],
            ['右クリック / ホイール', '45°左右回転（誤ジャンプなし）']
          ],
          key: [
            ['A / D・← / →', '左右レーン移動'],
            ['W / ↑ / Space', 'ジャンプ'],
            ['Q / E・Z / X・, / .', '45°左右回転']
          ]
        }
      },
      {
        id: 'g4_tips',
        title: '障害物一覧＆コース・ライフ',
        headline: '全6種の迫る障害物＆透過透け壁を完全攻略!!',
        itemGroups: [
          {
            heading: '登場する障害物一覧（全6種・後ろに罠がある壁は透けます）',
            accent: '#8b5cf6',
            items: [
              { img: '/assets/guide/obs_silhouette_wall.jpg', title: 'ツイン実写シルエット壁', text: '1P・2P両方のポーズ穴が白枠で並んで出現！自分の形の穴へ45°回転でフィットしよう。', tone: 'sky' },
              { img: '/assets/guide/obs_ground_rect.jpg', title: '地上四角穴', text: 'キャラ身長にぴったり合わせた地上ゲート。横ドラッグで素早くレーンを合わせよう！', tone: 'pink' },
              { img: '/assets/guide/obs_ceil_rect.jpg', title: '天井四角穴（ジャンプ抜け）', text: '空中に開いた四角穴（天井抜き）。タイミングよく画面タップで飛び込もう！', tone: 'amber' },
              { img: '/assets/guide/obs_diag_gate.jpg', title: '床貫通 斜めゲート（±45°）', text: '床までスパッと切り抜かれた45°斜めゲート。↺/↻ボタンで1回傾けて駆け抜けろ！', tone: 'purple' },
              { img: '/assets/stage/wallhole/hurdle_red.png', title: 'キャンディロールハードル', text: '赤・黄・水色の回転バー！2連・3連ハードルはリズムよくジャンプ回避。', tone: 'orange' },
              { img: '/assets/stage/wallhole/shark_fin_realistic_3d.png', title: 'おもちゃのサメ（背ビレ）', text: 'ランウェイの床スレスレを左右に往復しながら迫る！足元をジャンプでかわそう。', tone: 'slate' }
            ]
          }
        ],
        cards: [
          { title: 'コース＆ライフ設定', text: 'コース（ミックス：全種完全ランダム連結／シルエット祭り：高密度ツイン連発／ハードル＆サメ：3連＆複合特化）とライフ数（❤️1／❤️3／❤️5）を選べます。', tone: 'amber' }
        ]
      }
    ]
  },
  {
    id: 'game05',
    title: 'GAME 05 ぞろぞろニセモノかくれんぼ',
    accent: '#14b8a6',
    topics: [
      {
        id: 'g5_hud',
        title: 'バトル画面の見方',
        headline: '大群衆から「たった1体の本物」を見つけ出せ!!',
        image: '/assets/guide/hud_findclone.jpg',
        imageAlt: 'GAME 05 ぞろぞろニセモノかくれんぼ バトル画面表示',
        numbered: [
          ['プレイヤーHUD＆勝利★', '本物を先にタップすると「FOUND!」＋★がキラッと点灯！設定本数（2/3/5本）を先取で勝利。'],
          ['中央「TARGET」お題モニター＆経過時間', '各ラウンド開始時に2.5秒間「今回のお題はコレ!!」と全面表示されたあと、ここに常時表示されます。'],
          ['バラエティ豊かなニセモノ大群衆', '変装小物・白黒/金色違い・別キャラ乱入・半透明おばけ＆コマ回転・さかさま等に惑わされず本物だけをタップ！'],
          ['リアクションスタンプドック', '見つけた瞬間やお手つき時にポップなスタンプを飛ばして盛り上がろう！']
        ]
      },
      {
        id: 'g5_controls',
        title: '操作方法',
        headline: '本物1体だけを早押しタップ／クリック!!',
        ctrlGame: 'findclone',
        controls: {
          touch: [
            ['本物キャラをタップ', '即キャッチ（FOUND! ＆ ★+1）'],
            ['ニセモノ誤タップ', '1秒間お手つきフリーズ']
          ],
          mouse: [
            ['本物キャラ左クリック', '即キャッチ（FOUND! ＆ ★+1）'],
            ['ニセモノ誤クリック', '1秒間お手つきフリーズ']
          ],
          key: [
            ['マウス左クリック専用', '本物優先判定で密集時も狙いやすい']
          ]
        }
      },
      {
        id: 'g5_tips',
        title: 'ニセモノ図鑑＆メンバー選出',
        headline: '5種のニセモノ変装に騙されず本物を見抜け!!',
        itemGroups: [
          {
            heading: '登場するニセモノバリエーション（全5種）',
            accent: '#14b8a6',
            items: [
              { img: '/assets/guide/fake_disguise.jpg', title: 'バラエティ変装小物', text: 'パーティ帽・サングラス・ヒゲ・赤ピエロ鼻など、顔サイズにぴったり変装したニセモノ！', tone: 'pink' },
              { img: '/assets/guide/fake_monogold.jpg', title: '白黒＆金色違い', text: 'モノクロ写真やキンキラ金色に変色したニセモノ（色覚サポートONで破線リング表示）。', tone: 'amber' },
              { img: '/assets/guide/fake_other_char.jpg', title: '別キャラ乱入', text: 'デッキ内の別キャラが群衆に紛れ込んで視界をかき乱す！', tone: 'sky' },
              { img: '/assets/guide/fake_ghost_spin.jpg', title: '半透明おばけ＆コマ回転', text: 'うっすら透けたおばけや、その場でグルグル回るコマ回転ニセモノ！', tone: 'purple' },
              { img: '/assets/guide/fake_flip_squash.jpg', title: 'さかさま＆つぶれ', text: '上下逆さまやペシャンコに潰れたおもしろ変形ニセモノ！', tone: 'orange' }
            ]
          }
        ],
        cards: [
          { title: '出場メンバー選出＆重複なしお題', text: '準備画面で選んだ1〜5体（または「ALLおまかせ」）から毎ラウンド重複なしシャッフルでお題が出題されます。勝利条件は2本／3本／5本先取から選択OK！', tone: 'emerald' }
        ]
      }
    ]
  },
  {
    id: 'grandprix',
    title: 'PARTY GP H-1グランプリ',
    accent: '#eab308',
    topics: [
      {
        id: 'gp_overview',
        title: '連戦ツアー＆コース',
        headline: '全種目標準ルールで真の総合チャンピオンを決めろ!!',
        image: '/assets/cards/card_gp.jpg',
        imageAlt: 'PARTY GP H-1グランプリ 表彰ステージ',
        cards: [
          { title: '厳選3種目ツアー', text: 'おはじきスマッシュ → ぐらぐらバランスタワー → ぞろぞろニセモノかくれんぼ の3種目をテンポよく連戦！全種目標準ルールで公平に競います（個別モード側の設定はそのまま保持されます）。', tone: 'amber' },
          { title: '全5種目フル制覇ツアー', text: 'GAME 01〜05の全5ゲームをぶっ通しで戦い、最多勝利者が総合チャンピオンに輝きます！', tone: 'pink' },
          { title: 'バランス型キャラが有利！', text: '種目ごとに活きるポーズが違うため、どの競技でもクセなく戦えるポーズや、得意種目で確実に1勝を拾う戦略がカギ！', tone: 'sky' }
        ]
      },
      {
        id: 'gp_dan_rank',
        title: '段位認定＆認定証（1人用）',
        headline: 'シングル連戦の成績で「初段〜皆伝」へ昇段!!',
        image: '/assets/cards/card_gp.jpg',
        imageAlt: 'H-1グランプリ 1人用段位認定と認定証',
        cards: [
          { title: '試合内容で変動する累積ポイント昇段', text: '1人プレイ（VS CPU）でH-1グランプリを完走すると、勝利数・総合優勝（全5種目コースが高配点）・全勝ストレート・各種目の戦いぶりボーナス×CPU難易度倍率（よわい×0.7／ふつう×1.0／つよい×1.45）で段位ptを獲得し、「初段」から最高位「皆伝」まで昇段します！', tone: 'amber' },
          { title: '準ガチ査定＆降段ゼロ保護（オンライン非干渉）', text: '三段までは総合敗北時も減点なし。四段以上では総合敗北時にポイントが少し減りますが、一度到達した段位からは絶対に降段しない安心設計です（オンライン対戦には影響しません）。', tone: 'sky' },
          { title: '豪華な段位認定証＆専用4称号と連動', text: '準備画面や完走後からいつでも「H-1段位認定証」を表示し、画像保存・SNS共有・決着スクープ記念館への保存が可能！さらに初段・五段・名人・皆伝に到達すると専用称号も解放されます。', tone: 'purple' }
        ]
      }
    ]
  },
  {
    id: 'customize',
    title: 'キャラ作成・カスタマイズ',
    accent: '#3b82f6',
    topics: [
      {
        id: 'cust_cutout',
        title: 'AI切り抜き＆詳細編集',
        headline: '全身写真を2秒で自動切り抜き＆薄白フチ!!',
        image: '/assets/guide/ref_cutout_studio.jpg',
        imageAlt: 'キャラ作成・AI切り抜きスタジオ実画面',
        cards: [
          { title: '4種の自動切り抜き＆透過PNG保護', text: '実写人物AI・二次元高精細AI・透過PNGそのまま（VTuber立ち絵保護）・GB/BBクロマキー透過にワンタップ対応！ポーズを活かす極薄白フチを自動付与します。', tone: 'sky' },
          { title: '詳細編集スタジオ（最大400%拡大）', text: '消しゴム＆復元ブラシでの細かい手直し、サイズ・回転・左右反転、お好みの顔隠し設定を大画面スタジオで仕上げられます。', tone: 'emerald' },
          { title: 'ムチャぶりお題ガチャ＆デッキから再編集', text: 'ポーズに迷ったら36種の「ムチャぶりお題ガチャ」を回してみよう！登録済みキャラの修正は、マイキャラデッキ一覧の「キャラをカスタマイズ」からいつでも行えます。', tone: 'amber' }
        ]
      },
      {
        id: 'cust_hurt_poses',
        title: '顔だけ変顔＆6技ポーズ',
        headline: '体はそのまま「顔だけ変顔」＆専用6技カスタム!!',
        image: '/assets/guide/ref_deck_poses.jpg',
        imageAlt: 'マイキャラデッキ一覧（変顔・6技ポーズ・キャラパック管理画面）',
        cards: [
          { title: '顔だけ変顔（自動切り取り／手動編集の2択対応）', text: '「変顔を撮影」または「写真ファイルを選択」すると、「自動で切り取る（AI髪込み首上切り抜き）」と「自分で編集する（詳細編集スタジオで自由に仕上げ）」の2択を選べます！', tone: 'pink' },
          { title: 'キャラカスタマイズ（全身・変顔・6技ポーズ一括管理）', text: 'マイキャラデッキ一覧の「キャラをカスタマイズ」から、全身・変顔・タイマン専用6技ポーズすべての「詳細編集」「再撮影」「写真選択」をまとめて行えます！', tone: 'purple' }
        ]
      },
      {
        id: 'cust_profile_pack',
        title: 'プロフィール・キャラパック・スタンプ',
        headline: '丸型アイコン・スタンプ・パック共有まで自在!!',
        image: '/assets/guide/ref_profile_stamps.jpg',
        imageAlt: 'プレイヤー名＆丸型プロフィール画像設定画面と対戦スタンプ4枠編集画面',
        cards: [
          { title: 'プレイヤー名＆丸型プロフィール画像', text: '「カスタマイズ → プレイヤー設定」で登録した名前（最大6文字）と丸型トリミング画像は、試合中HUD・VS遷移・コイントス・勝敗カードに自動反映！', tone: 'sky' },
          { title: '対戦スタンプ4枠カスタマイズ', text: '「カスタマイズ → 対戦スタンプ編集」から4枠のアイコンとセリフ（最大8文字）を自由に編集できます。', tone: 'orange' },
          { title: 'キャラパック保存・読込（.json）', text: 'マイキャラデッキ一覧から登録キャラ一式をファイル書き出しして、別端末への引っ越しや友達への共有がワンタップで完結！', tone: 'emerald' }
        ]
      },
      {
        id: 'cust_titles_album',
        title: '称号コレクション＆決着スクープ記念館',
        headline: '全40種の肩書き装備＆お気に入りスクープ24枚保存!!',
        image: '/assets/guide/ref_lobby.jpg',
        imageAlt: 'カスタマイズメニュー（称号コレクション・決着スクープ記念館）',
        cards: [
          { title: '称号コレクション（全40種・銅／銀／金／虹）', text: '連勝・各種目の神プレイ・H-1段位認定・隠し条件（6種）を達成するとユニークな称号が解放！「カスタマイズ → 称号コレクション」やオンライン待機室から装備すると、待機室の名札と決着スクープ画像3構図の肩書きに反映されます。', tone: 'amber' },
          { title: '決着スクープ画像（3構図ワンタップ切替）', text: '試合後の「シェア画像」ボタンから、①号外新聞（東トイスポ） ②表彰台＆犬神家クレーター ③特番バラエティ の3構図と見出しを自由に切り替えて保存・共有・X投稿できます（顔モザイク焼き込み＆シルエット保護も完全維持）。', tone: 'pink' },
          { title: '決着スクープ記念館（最大24枚マイアルバム）', text: '気に入った決着スクープ画像やH-1段位認定証を「記念館に保存」でゲーム内へ最大24枚コレクション！「カスタマイズ → 決着スクープ記念館」から構図別フィルタでいつでも見返し・再保存・再共有できます（無警告の自動削除は行われません）。', tone: 'sky' }
        ]
      }
    ]
  },
  {
    id: 'settings',
    title: '設定',
    accent: '#64748b',
    topics: [
      {
        id: 'set_audio_battle',
        title: '音量・バトル中メニュー',
        headline: 'BGM・SE音量調整＆試合中ポーズ管理!!',
        image: '/assets/guide/ref_settings.jpg',
        imageAlt: 'ゲーム設定モーダル実画面（音量スライダー・表示サポート・セーフモード）',
        cards: [
          { title: 'BGM／SE音量（自動保存）', text: '設定画面からBGM・効果音の音量をそれぞれ個別に調整・ミュートできます（初回既定値50%・設定を保存して閉じるで確定。実況ボイスは今後アップデートで差し替え予定）。', tone: 'sky' },
          { title: 'バトル中の設定メニュー', text: 'シングルプレイ中は右上の「設定（⚙）」を開くと試合が自動で一時停止！オンライン対戦中は同期維持のため試合を止めずに音量調整や1行ガイド確認ができ、ホストは試合中止（全員準備画面へ）、ゲストはルーム退出が行えます。', tone: 'amber' }
        ]
      },
      {
        id: 'set_accessibility',
        title: 'アクセシビリティ設定',
        headline: '誰でも遊びやすい視覚＆演出サポート!!',
        image: '/assets/guide/ref_settings.jpg',
        imageAlt: 'アクセシビリティ設定トグル（画面揺れ・点滅控えめ・色覚サポート）',
        cards: [
          { title: '画面揺れ演出／点滅・フラッシュ控えめ', text: '激しいシェイクやフラッシュ演出が苦手な場合、設定画面からいつでもOFF・控えめモードへ切り替えられます。', tone: 'emerald' },
          { title: '色覚サポートモード', text: 'ONにすると1Pに「★」・2Pに「◆」マークを併記し、ぞろぞろニセモノかくれんぼの色違いニセモノにも判別用破線リングを追加します。', tone: 'sky' }
        ]
      }
    ]
  },
  {
    id: 'safety',
    title: '安心機能',
    accent: '#10b981',
    topics: [
      {
        id: 'safe_mosaic',
        title: '顔モザイク焼き込み＆AI顔隠し',
        headline: '素顔データを残さないピクセル直接焼き込み!!',
        image: '/assets/guide/diag_face_ai_flow.jpg',
        imageAlt: '478点AI自動顔隠しとピクセル焼き込み保護フロー',
        cards: [
          { title: '478点AI顔メッシュによる自動フィット', text: '3段ハイブリッドAI（FaceDetector＋PoseLandmarker＋FaceLandmarker 478点）が傾いた顔や横蹴りポーズの目元まで自動検出し、黒目線・サングラス・モザイク・ニコニコお面をぴったり配置！', tone: 'emerald' },
          { title: '完全ピクセル焼き込み保護', text: '顔隠しはキャラ保存時に画像ピクセル自体へ直接焼き込まれるため、素顔データがアプリや共有パック内に一切残りません。後から変顔を差し替えても顔隠し設定が自動再適用されます。', tone: 'sky' }
        ]
      },
      {
        id: 'safe_privacy',
        title: 'ローカル保存＆セーフモード',
        headline: '写真は外部サーバーへ一切送信されません!!',
        image: '/assets/guide/ref_safe_privacy.jpg',
        imageAlt: '完全ローカル保存と初回シルエット保護の図解',
        cards: [
          { title: 'ブラウザ内ローカル完結（サーバー送信ゼロ）', text: '撮影した写真・AI切り抜き・顔検出・マイキャラ・戦績はすべてお使いのスマホ／PCブラウザ内のみで処理・保存されます。外部サーバーへ勝手に保存されることはありません。', tone: 'emerald' },
          { title: '初回シルエット保護（セーフモード）', text: 'ONにすると、初見の相手キャラを最初は「黒塗り？シルエット」で保護表示し、意図しない画像映り込みを防ぎます（実況配信時にも安心です）。', tone: 'amber' }
        ]
      }
    ]
  },
  {
    id: 'faq',
    title: 'FAQ',
    accent: '#475569',
    topics: [
      {
        id: 'faq_qa',
        title: 'よくある質問',
        headline: '困った時はこちらをチェック!!',
        image: '/assets/guide/ref_cutout_studio.jpg',
        imageAlt: '詳細編集スタジオ・キャラパック管理の参考画面',
        cards: [
          { title: 'Q. 登録したキャラや記録はどこに保存される？', text: 'マイキャラ・戦績・称号コレクション・H-1段位・決着スクープ記念館の画像まですべてお使いのスマホ・PCブラウザ内（ローカルストレージ／IndexedDB）のみに保存されます。キャラを別端末へ移す場合はデッキ一覧の「キャラパック保存」→「パック読込」をご利用ください。', tone: 'sky' },
          { title: 'Q. 写真がうまく切り抜けない／顔位置が少しズレた時は？', text: '取り込み後の「詳細編集」スタジオで、4種の自動切り抜き切替・拡大消しゴム／復元ブラシ・顔隠し枠のドラッグ微調整がいつでも行えます。', tone: 'amber' },
          { title: 'Q. スマホでホーム画面に追加（アプリ風に遊ぶ）できる？', text: 'はい！PWA対応のため、Safari「共有 → ホーム画面に追加」またはChrome「アプリをインストール」で全画面アプリのように起動できます。', tone: 'emerald' },
          { title: 'Q. オンライン対戦で種目・ルールはどちらが決めるの？', text: '部屋を作ったホスト（1P）のみが種目・ルール選択とバトル開始を行えます。参加したゲスト（2P）はホストの設定をリアルタイムで見ながら自分のキャラを選び、「準備OK！」ボタンを押して待機します。', tone: 'purple' }
        ]
      },
      {
        id: 'faq_credits',
        title: 'クレジット・ライセンス',
        headline: '使用しているオープンソース技術・素材',
        image: '/assets/guide/ref_settings.jpg',
        imageAlt: '設定画面下部のクレジット・ライセンス表記',
        cards: [
          { title: '描画・物理・AIエンジン', text: '描画：PixiJS v8（MIT）／物理演算：Matter.js・Planck.js（MIT）／アニメーション：GSAP・lottie-web（MIT）／ローカルAI：MediaPipe Tasks Vision（Apache 2.0）', tone: 'sky' },
          { title: 'アイコン・フォント・規約', text: 'ベクターアイコン：game-icons.net（CC BY 3.0）／フォント：Google Fonts（SIL OFL）／利用規約・プライバシーポリシーはタイトル画面下部リンクより常時確認できます。', tone: 'slate' }
        ]
      }
    ]
  }
];
