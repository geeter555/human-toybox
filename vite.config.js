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

export default defineConfig({
  customLogger: logger,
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
