import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mpDir = path.join(__dirname, '..', 'node_modules', '@mediapipe', 'tasks-vision');

const EMPTY_SOURCEMAP = JSON.stringify({
  version: 3,
  sources: [],
  names: [],
  mappings: ''
});

try {
  if (fs.existsSync(mpDir)) {
    const targets = ['vision_bundle_mjs.js.map', 'vision_bundle.js.map'];
    for (const file of fs.readdirSync(mpDir)) {
      if (file.endsWith('.js') || file.endsWith('.mjs')) {
        const content = fs.readFileSync(path.join(mpDir, file), 'utf8');
        const m = content.match(/sourceMappingURL=([^\s]+)/);
        if (m && m[1] && !m[1].startsWith('data:')) {
          targets.push(m[1].trim());
        }
      }
    }
    for (const mapName of new Set(targets)) {
      const mapPath = path.join(mpDir, mapName);
      if (!fs.existsSync(mapPath)) {
        fs.writeFileSync(mapPath, EMPTY_SOURCEMAP, 'utf8');
      }
    }
  }
} catch (_) {
  // Ignore non-critical fs warnings
}
