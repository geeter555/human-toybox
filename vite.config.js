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
          if (!id.includes('node_modules')) return;
          if (id.includes('pixi.js') || id.includes('@pixi')) return 'vendor-pixi';
          if (id.includes('matter-js') || id.includes('planck') || id.includes('poly-decomp')) return 'vendor-physics';
          if (id.includes('@mediapipe')) return 'vendor-ai';
          if (id.includes('peerjs')) return 'vendor-peer';
          if (id.includes('gsap') || id.includes('lottie-web')) return 'vendor-anim';
        }
      }
    }
  }
});
