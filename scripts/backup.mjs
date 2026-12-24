import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_DIR = path.resolve(__dirname, '..');
const PARENT_DIR = path.dirname(PROJECT_DIR);
const BACKUP_DIR = path.join(PARENT_DIR, 'HUMAN_TOYBOX_backups');
const EXCLUDE_DIRS = new Set(['node_modules', 'dist', '.git']);

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getTimestamp() {
  const now = new Date();
  const y = now.getFullYear();
  const m = pad2(now.getMonth() + 1);
  const d = pad2(now.getDate());
  const hh = pad2(now.getHours());
  const mm = pad2(now.getMinutes());
  return {
    stamp: `${y}${m}${d}_${hh}${mm}`,
    readable: `${y}-${m}-${d} ${hh}:${mm}`,
    dosTime: ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((Math.floor(now.getSeconds() / 2)) & 0x1f),
    dosDate: (((Math.max(1980, y) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f)
  };
}

// =========================================================================
// 1. Optional Git Savepoint (runs automatically if git is installed)
// =========================================================================
function findGitExecutable() {
  const candidates = [
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files\\Git\\bin\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'cmd', 'git.exe')
  ];
  for (const cand of candidates) {
    if (!cand) continue;
    try {
      execFileSync(cand, ['--version'], { stdio: 'ignore' });
      return cand;
    } catch {
      // try next
    }
  }
  return null;
}

function runGitSavepoint(customMsg, readableTs) {
  const gitBin = findGitExecutable();
  if (!gitBin) {
    console.log('[Backup][Git] git コマンドが見つからないため、Gitコミットはスキップしました（Git導入後は自動でセーブポイントを作成します）。');
    return { available: false };
  }

  const runGit = (args) => execFileSync(gitBin, args, { cwd: PROJECT_DIR, encoding: 'utf8' }).trim();

  if (!fs.existsSync(path.join(PROJECT_DIR, '.git'))) {
    runGit(['init']);
    console.log('[Backup][Git] 新規Gitリポジトリを初期化しました。');
  }

  // Ensure local user.name / user.email if unset so commit never fails
  try {
    if (!runGit(['config', 'user.name'])) throw new Error('empty');
  } catch {
    runGit(['config', 'user.name', 'HUMAN TOYBOX Backup']);
  }
  try {
    if (!runGit(['config', 'user.email'])) throw new Error('empty');
  } catch {
    runGit(['config', 'user.email', 'backup@human-toybox.local']);
  }

  runGit(['add', '-A']);
  const status = runGit(['status', '--porcelain']);
  if (!status) {
    let head = '';
    try { head = runGit(['rev-parse', '--short', 'HEAD']); } catch {}
    console.log(`[Backup][Git] 変更なし（現在のコミット: ${head || 'なし'}）`);
    return { available: true, committed: false, head };
  }

  const msg = customMsg || `バックアップ (${readableTs})`;
  runGit(['commit', '-m', msg]);
  const head = runGit(['rev-parse', '--short', 'HEAD']);
  console.log(`[Backup][Git] コミット作成完了: ${head} "${msg}"`);
  return { available: true, committed: true, head, msg };
}

// =========================================================================
// 2. Pure-Node UTF-8 ZIP Archive Creation (excludes node_modules, dist, .git)
// =========================================================================
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(rootDir, relDir = '', list = []) {
  const fullDir = relDir ? path.join(rootDir, relDir) : rootDir;
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (ent.isDirectory()) {
      if (EXCLUDE_DIRS.has(ent.name)) continue;
      const nextRel = relDir ? `${relDir}/${ent.name}` : ent.name;
      collectFiles(rootDir, nextRel, list);
    } else if (ent.isFile()) {
      const relPath = relDir ? `${relDir}/${ent.name}` : ent.name;
      list.push({ relPath, absPath: path.join(fullDir, ent.name) });
    }
  }
  return list;
}

function createZipArchive(outZipPath, files, dosTime, dosDate) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.absPath);
    const nameBuf = Buffer.from(file.relPath, 'utf8');
    const crc = crc32(raw);

    // Already-compressed media files use STORE (0) for speed; text/others use DEFLATE (8)
    const ext = path.extname(file.relPath).toLowerCase();
    const alreadyCompressed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.mp3', '.ogg', '.wav', '.woff2', '.zip']);
    let method = 8;
    let payload = zlib.deflateRawSync(raw, { level: 6 });
    if (alreadyCompressed.has(ext) || payload.length >= raw.length) {
      method = 0;
      payload = raw;
    }

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);         // version needed 2.0
    lfh.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localChunks.push(lfh, nameBuf, payload);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);         // version made by
    cdh.writeUInt16LE(20, 6);         // version needed
    cdh.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outZipPath, Buffer.concat([...localChunks, centralDir, eocd]));
}

// =========================================================================
// Main
// =========================================================================
const customMsg = process.argv.slice(2).join(' ').trim();
const ts = getTimestamp();

runGitSavepoint(customMsg, ts.readable);

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const zipName = `backup_${ts.stamp}.zip`;
const zipPath = path.join(BACKUP_DIR, zipName);

const files = collectFiles(PROJECT_DIR);
createZipArchive(zipPath, files, ts.dosTime, ts.dosDate);

const sizeMB = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
console.log(`[Backup][ZIP] 保存完了: ${zipPath}`);
console.log(`[Backup][ZIP] 対象ファイル数: ${files.length} 件 / サイズ: ${sizeMB} MB（除外: node_modules, dist, .git）`);
