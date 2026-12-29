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

export default defineConfig({
  customLogger: logger,
  plugins: [autoStampServiceWorkerPlugin()],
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
          if (norm.includes('/src/guide_data.js') || norm.includes('/src/guide_ctrl_diagrams.js')) return 'guide-bundle';
        }
      }
    }
  }
});
