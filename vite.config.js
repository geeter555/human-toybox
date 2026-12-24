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
    outDir: 'dist'
  }
});
