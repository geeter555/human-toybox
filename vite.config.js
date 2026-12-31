import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, createLogger } from 'vite';

const logger = createLogger();
const origWarn = logger.warn.bind(logger);
const origError = logger.error.bind(logger);

logger.warn = (msg, options) => {
  if (typeof msg === 'string' && msg.includes('Failed to load source map')) return;
  origWarn(msg, options);
};
logger.error = (msg, options) => {
  if (typeof msg === 'string' && msg.includes('Failed to load source map')) return;
  origError(msg, options);
};

// 本番ビルドごとに dist/sw.js の CACHE_VERSION を自動採番し、スマホPWAの旧キャッシュ滞留を恒久防止
function autoStampServiceWorkerPlugin() {
  return {
    name: 'human-toybox-sw-stamp',
    closeBundle() {
      const distSw = path.resolve(process.cwd(), 'dist', 'sw.js');
      if (!fs.existsSync(distSw)) return;
      const raw = fs.readFileSync(distSw, 'utf8');
      if (!raw.includes('__HTB_SW_BUILD_STAMP__')) return;
      const stamp = `human-toybox-build-${Date.now()}`;
      fs.writeFileSync(distSw, raw.replace(/__HTB_SW_BUILD_STAMP__/g, stamp), 'utf8');
    }
  };
}

// 本番ビルドごとに dist/index.html からリダイレクト無しの静的英語版 dist/en/index.html を自動生成（Google SEO満点化）
function generateStaticEnglishEntryPlugin() {
  return {
    name: 'human-toybox-en-static-entry',
    closeBundle() {
      const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
      if (!fs.existsSync(distIndexPath)) return;
      let html = fs.readFileSync(distIndexPath, 'utf8');
      const enTitle = 'HUMAN TOYBOX — Cutout Photo Physics Party!';
      const enDesc = 'Turn any full-body photo into a chaotic physics fighter! 2-second local AI cutout, burn-in face mask safety, 5 wild minigames — Solo CPU & Online 4-Digit Rooms, free in your browser!';
      const enOgDesc = 'Your pose becomes your hitbox & stats! 2-sec AI cutout, face-mask privacy, and 5 hilarious physics party games. Free in browser — Solo CPU & Online 4-Digit Rooms!';
      const enJsonLd = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoGame',
        name: 'HUMAN TOYBOX',
        alternateName: ['HUMAN TOYBOX', 'Human Toybox', 'ヒューマントイボックス'],
        url: 'https://human-toybox.pages.dev/en/',
        image: 'https://human-toybox.pages.dev/ogp_en.jpg?v=2',
        description: 'Turn any full-body pose photo into a physics party fighter in 2 seconds! 5 chaotic minigames — Solo CPU & Online 4-Digit Rooms, free in your browser with no download or sign-up.',
        inLanguage: ['en', 'ja'],
        genre: ['Party Game', 'Physics Action', 'Casual Game'],
        gamePlatform: ['Web Browser', 'Mobile Web'],
        operatingSystem: 'Any (Web Browser)',
        applicationCategory: 'Game',
        playMode: ['SinglePlayer', 'MultiPlayer'],
        author: {
          '@type': 'Organization',
          name: 'GEETERU GAMES',
          url: 'https://x.com/geeteru_games',
          sameAs: ['https://x.com/geeteru_games', 'https://www.youtube.com/@geeteru_games']
        },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock'
        }
      }, null, 2);

      html = html
        .replace('<html lang="ja"', '<html lang="en"')
        .replace(/<title>[^<]*<\/title>/, `<title>${enTitle}</title>`)
        .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${enDesc}" />`)
        .replace(/<meta property="og:site_name" content="[^"]*" \/>/, '<meta property="og:site_name" content="HUMAN TOYBOX" />')
        .replace(/<meta property="og:locale" content="ja_JP" \/>/, '<meta property="og:locale" content="en_US" />\n  <meta property="og:locale:alternate" content="ja_JP" />')
        .replace(/<meta property="og:url" content="[^"]*" \/>/, '<meta property="og:url" content="https://human-toybox.pages.dev/en/" />')
        .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${enTitle}" />`)
        .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${enOgDesc}" />`)
        .replace(/<meta property="og:image" content="[^"]*" \/>/, '<meta property="og:image" content="https://human-toybox.pages.dev/ogp_en.jpg?v=2" />')
        .replace(/<meta property="og:image:secure_url" content="[^"]*" \/>/, '<meta property="og:image:secure_url" content="https://human-toybox.pages.dev/ogp_en.jpg?v=2" />')
        .replace(/<meta property="og:image:alt" content="[^"]*" \/>/, '<meta property="og:image:alt" content="HUMAN TOYBOX — Cutout Photo Physics Party! 5 Physics Minigames" />')
        .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${enTitle}" />`)
        .replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${enOgDesc}" />`)
        .replace(/<meta name="twitter:image" content="[^"]*" \/>/, '<meta name="twitter:image" content="https://human-toybox.pages.dev/ogp_en.jpg?v=2" />')
        .replace(/<meta name="twitter:image:alt" content="[^"]*" \/>/, '<meta name="twitter:image:alt" content="HUMAN TOYBOX — Cutout Photo Physics Party!" />')
        .replace('<link rel="canonical" href="https://human-toybox.pages.dev/" />', '<link rel="canonical" href="https://human-toybox.pages.dev/en/" />')
        .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">\n${enJsonLd}\n  </script>`)
        .replace('<body class="in-title-mode">', '<body class="in-title-mode" data-lang="en" data-force-lang="en">')
        .replace('<span data-i18n-ignore="1">EN</span>', '<span data-i18n-ignore="1">日本語</span>')
        .replace('＼ 実写ポーズ切り抜きパーティ大乱闘 ／', '＼ Real-Photo Cutout Physics Party! ／')
        .replace('<span id="title-start-btn-txt">ゲームスタート！</span>', '<span id="title-start-btn-txt">START GAME!</span>')
        .replace('<span>なにするゲーム？？</span>', '<span>HOW IT WORKS?</span>')
        .replace('プレイ開始で利用規約に同意したものとみなします', 'By playing, you agree to the Terms of Use.')
        .replace('<span>公式X</span>', '<span>Official X</span>')
        .replace('🔰 迷ったらコレ！（人気No.1）', '🔰 Start Here! (#1 Popular)')
        .replace('<a href="/privacy.html" target="_blank" rel="noopener noreferrer" class="title-legal-link">利用規約・プライバシーポリシー</a>', '<a href="/privacy.html?lang=en" target="_blank" rel="noopener noreferrer" class="title-legal-link">Terms &amp; Privacy Policy</a>');

      const outDir = path.resolve(process.cwd(), 'dist', 'en');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
    }
  };
}

export default defineConfig({
  customLogger: logger,
  plugins: [autoStampServiceWorkerPlugin(), generateStaticEnglishEntryPlugin()],
  server: {
    port: 5173,
    host: true
  },
  optimizeDeps: {
    exclude: ['@mediapipe/tasks-vision']
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/')) {
            if (norm.includes('/pixi.js/') || norm.includes('/@pixi/')) return 'vendor-pixi';
            if (norm.includes('/matter-js/') || norm.includes('/planck/') || norm.includes('/poly-decomp/')) return 'vendor-physics';
            if (norm.includes('/@mediapipe/')) return 'vendor-ai';
            if (norm.includes('/@tensorflow/')) return 'vendor-nsfw';
            if (norm.includes('/peerjs/')) return 'vendor-peer';
            if (norm.includes('/gsap/') || norm.includes('/lottie-web/')) return 'vendor-anim';
            return;
          }
          if (norm.includes('/src/physics_ohajiki.js') || norm.includes('/src/ohajiki_vfx.js')) return 'game-ohajiki';
          if (norm.includes('/src/game_ragdoll.js') || norm.includes('/src/pixi_ragdoll_vfx.js') || norm.includes('/src/pose_rig.js')) return 'game-ragdoll';
          if (norm.includes('/src/game_wallhole.js') || norm.includes('/src/pixi_wallhole_vfx.js')) return 'game-wallhole';
          if (norm.includes('/src/game_findclone.js') || norm.includes('/src/pixi_findclone_vfx.js')) return 'game-findclone';
          if (norm.includes('/src/game_bridge.js') || norm.includes('/src/pixi_tower_vfx.js')) return 'game-bridge';
          if (norm.includes('/src/cutout.js') || norm.includes('/src/tower_physics.js')) return 'cutout-core';
          if (norm.includes('/src/result_collage.js') || norm.includes('/src/result_card.js')) return 'share-collage';
          if (norm.includes('/src/guide_data.js') || norm.includes('/src/guide_ctrl_diagrams.js')) return 'guide-bundle';
        }
      }
    }
  }
});
