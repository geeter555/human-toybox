// =========================================================================
// HUMAN TOYBOX 統一カラーパレット（A3: Lospec準拠・昼バラエティポップ設計）
// =========================================================================
// 画面全体の「明るい・読みやすい・色覚に配慮・ポップな統一感」を保つための
// 単一ソース（Single Source of Truth）トークン定義。

export const TOYBOX_PALETTE = Object.freeze({
  ink: '#1c103b',
  inkSoft: '#352659',
  cream: '#fffaf0',
  white: '#ffffff',

  // プレイヤー識別色（青シアン × ローズピンクの高コントラスト対比）
  p1: {
    main: '#00b4ff',
    light: '#5ce1ff',
    dark: '#0077cc',
    glow: 'rgba(0, 180, 255, 0.42)'
  },
  p2: {
    main: '#ff2d78',
    light: '#ff8cb8',
    dark: '#c81458',
    glow: 'rgba(255, 45, 120, 0.42)'
  },

  // 演出アクセント（必殺・星・警告・回復）
  gold: '#ffe047',
  orange: '#ff9f1c',
  danger: '#ff2a5f',
  mint: '#2ee6b8',
  purple: '#9d4edd',

  // おはじきスマッシュ ステージテーマ別パレット
  ohajikiStages: {
    standard: {
      floorStops: ['#fffaf0', '#f6e6c4', '#e7cb93'],
      outerDash: 'rgba(255, 71, 126, 0.26)',
      innerRing: 'rgba(217, 119, 6, 0.22)',
      emblemHalo: 'rgba(255, 166, 0, 0.12)',
      emblemStar: 'rgba(255, 255, 255, 0.52)',
      shikiriLine: 'rgba(28, 16, 59, 0.16)',
      wallBase: '#37d6ff',
      wallCracked: '#ff8c24',
      wallRepaired: '#2ee6b8',
      shardHighlight: 'rgba(255, 255, 255, 0.55)'
    },
    ice: {
      floorStops: ['#f0fbff', '#d4f3ff', '#a8e4ff'],
      outerDash: 'rgba(0, 150, 230, 0.24)',
      innerRing: 'rgba(0, 119, 255, 0.16)',
      emblemHalo: 'rgba(0, 180, 255, 0.10)',
      emblemStar: 'rgba(255, 255, 255, 0.45)',
      shikiriLine: 'rgba(0, 119, 255, 0.22)',
      wallBase: '#4ae3ff',
      wallCracked: '#ff8c24',
      wallRepaired: '#2ee6b8',
      shardHighlight: 'rgba(255, 255, 255, 0.78)'
    },
    stone: {
      floorStops: ['#e3ded5', '#c5beb1', '#9c9486'],
      outerDash: 'rgba(74, 62, 48, 0.30)',
      innerRing: 'rgba(54, 46, 38, 0.24)',
      emblemHalo: 'rgba(54, 46, 38, 0.12)',
      emblemStar: 'rgba(245, 240, 230, 0.34)',
      shikiriLine: 'rgba(42, 35, 28, 0.28)',
      wallBase: '#66d2e8',
      wallCracked: '#ff7b24',
      wallRepaired: '#36d6a8',
      shardHighlight: 'rgba(255, 250, 240, 0.45)'
    }
  },

  // ぐらぐらバランスタワー 台座パレット
  towerPedestals: {
    standard: {
      top: '#ffe047',
      body: '#ff9f1c',
      stripe: '#ff5d8f',
      ink: '#1c103b'
    },
    narrow: {
      top: '#72efdd',
      body: '#00b4d8',
      stripe: '#ff477e',
      ink: '#1c103b'
    },
    seesaw: {
      top: '#ffd166',
      body: '#ef476f',
      stripe: '#06d6a0',
      ink: '#1c103b'
    }
  }
});

export function getOhajikiPalette(themeKey) {
  return TOYBOX_PALETTE.ohajikiStages[themeKey] || TOYBOX_PALETTE.ohajikiStages.standard;
}

export function getTowerPedestalPalette(stageMode) {
  return TOYBOX_PALETTE.towerPedestals[stageMode] || TOYBOX_PALETTE.towerPedestals.standard;
}
