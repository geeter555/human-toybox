#!/usr/bin/env node
/**
 * scripts/rembg_cutout.mjs
 * -------------------------------------------------------------------------
 * 開発PC用 ローカルAI背景透過バッチパイプライン（rembg[cpu,cli] ラッパー）
 * - Windows Anaconda 環境での OpenSSL / Pillow DLL パス（Library\bin）を自動補完
 * - 単一ファイル透過・フォルダ一括透過・モデル切替・余白トリミング・透過率実測に対応
 *
 * 使い方:
 *   node scripts/rembg_cutout.mjs <inputFileOrDir> <outputFileOrDir> [--model u2net|isnet-general-use|isnet-anime] [--alpha-matting] [--trim]
 * -------------------------------------------------------------------------
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REMBG_ENV_CANDIDATES = [
  'C:\\Users\\Public\\tools\\rembg_py311',
  'C:\\Users\\yonghwi\\Anaconda3\\envs\\rembg'
];
const DEFAULT_REMBG_ENV =
  REMBG_ENV_CANDIDATES.find((p) => fs.existsSync(path.join(p, 'python.exe'))) ||
  REMBG_ENV_CANDIDATES[0];
const DEFAULT_ANACONDA_BASE = 'C:\\Users\\yonghwi\\Anaconda3';
const DEFAULT_U2NET_HOME = 'C:\\Users\\Public\\tools\\u2net_models';

function buildAugmentedEnv() {
  fs.mkdirSync(DEFAULT_U2NET_HOME, { recursive: true });
  const extraPaths = [
    path.join(DEFAULT_REMBG_ENV, 'Library', 'bin'),
    path.join(DEFAULT_REMBG_ENV, 'Scripts'),
    DEFAULT_REMBG_ENV,
    path.join(DEFAULT_ANACONDA_BASE, 'Library', 'bin'),
    path.join(DEFAULT_ANACONDA_BASE, 'Scripts')
  ].filter((p) => fs.existsSync(p));

  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  return {
    ...process.env,
    U2NET_HOME: process.env.U2NET_HOME || DEFAULT_U2NET_HOME,
    [pathKey]: [...extraPaths, process.env[pathKey] || ''].join(path.delimiter)
  };
}

function resolveBinaries() {
  const rembgCandidates = [
    process.env.REMBG_BIN,
    path.join(DEFAULT_REMBG_ENV, 'Scripts', 'rembg.exe'),
    'rembg'
  ].filter(Boolean);

  const pythonCandidates = [
    process.env.REMBG_PYTHON,
    path.join(DEFAULT_REMBG_ENV, 'python.exe'),
    'python'
  ].filter(Boolean);

  const rembgBin = rembgCandidates.find((c) => c === 'rembg' || fs.existsSync(c)) || 'rembg';
  const pythonBin = pythonCandidates.find((c) => c === 'python' || fs.existsSync(c)) || 'python';
  return { rembgBin, pythonBin };
}

function parseArgs(argv) {
  const positional = [];
  let model = 'u2net';
  let alphaMatting = false;
  let trim = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--model' || arg === '-m') {
      model = argv[++i] || 'u2net';
    } else if (arg === '--alpha-matting' || arg === '-a') {
      alphaMatting = true;
    } else if (arg === '--trim') {
      trim = true;
    } else if (arg === '--help' || arg === '-h') {
      positional.length = 0;
      break;
    } else {
      positional.push(arg);
    }
  }
  return { input: positional[0], output: positional[1], model, alphaMatting, trim };
}

function verifyAndOptionallyTrim(pythonBin, env, targetPath, trim) {
  const pyCode = `
import json, os, sys
from PIL import Image

target = sys.argv[1]
do_trim = sys.argv[2] == "1"
files = []
if os.path.isdir(target):
    for name in sorted(os.listdir(target)):
        if name.lower().endswith(".png"):
            files.append(os.path.join(target, name))
elif os.path.isfile(target):
    files.append(target)

report = []
for fp in files:
    im = Image.open(fp).convert("RGBA")
    if do_trim:
        alpha = im.getchannel("A")
        bbox = alpha.getbbox()
        if bbox:
            pad = 4
            x0 = max(0, bbox[0] - pad)
            y0 = max(0, bbox[1] - pad)
            x1 = min(im.width, bbox[2] + pad)
            y1 = min(im.height, bbox[3] + pad)
            im = im.crop((x0, y0, x1, y1))
            im.save(fp, "PNG", optimize=True)
    alpha_bytes = im.getchannel("A").tobytes()
    total = len(alpha_bytes)
    transparent = sum(1 for a in alpha_bytes if a < 16)
    ratio = round((transparent / total) * 100.0, 2) if total else 0.0
    report.append({
        "file": os.path.basename(fp),
        "width": im.width,
        "height": im.height,
        "transparentPct": ratio,
        "bytes": os.path.getsize(fp)
    })
print(json.dumps(report, ensure_ascii=False))
`;
  const res = spawnSync(pythonBin, ['-c', pyCode, targetPath, trim ? '1' : '0'], {
    env,
    encoding: 'utf8'
  });
  if (res.status !== 0) {
    throw new Error(`Alpha verification failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout.trim() || '[]');
}

function main() {
  const { input, output, model, alphaMatting, trim } = parseArgs(process.argv.slice(2));
  if (!input || !output) {
    console.log(
      'Usage:\n' +
      '  Single: node scripts/rembg_cutout.mjs <in.jpg|png> <out.png> [--model u2net|isnet-general-use|isnet-anime] [--alpha-matting] [--trim]\n' +
      '  Folder: node scripts/rembg_cutout.mjs <inDir> <outDir> [--model u2net|isnet-general-use|isnet-anime] [--alpha-matting] [--trim]'
    );
    process.exit(input ? 0 : 1);
  }

  const inPath = path.resolve(input);
  const outPath = path.resolve(output);
  if (!fs.existsSync(inPath)) {
    console.error(`[rembg_cutout] Input not found: ${inPath}`);
    process.exit(1);
  }

  const isDir = fs.statSync(inPath).isDirectory();
  if (isDir) {
    fs.mkdirSync(outPath, { recursive: true });
  } else {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
  }

  const env = buildAugmentedEnv();
  const { rembgBin, pythonBin } = resolveBinaries();
  const subcmd = isDir ? 'p' : 'i';
  const args = [subcmd, '-m', model];
  if (alphaMatting) args.push('-a');
  args.push(inPath, outPath);

  console.log(`[rembg_cutout] Running: ${rembgBin} ${args.join(' ')}`);
  const run = spawnSync(rembgBin, args, { env, stdio: 'inherit' });
  if (run.error) {
    console.error(`[rembg_cutout] Failed to launch rembg: ${run.error.message}`);
    process.exit(1);
  }
  if (run.status !== 0) {
    process.exit(run.status ?? 1);
  }

  const summary = verifyAndOptionallyTrim(pythonBin, env, outPath, trim);
  console.log('[rembg_cutout] Completed:', JSON.stringify(summary, null, 2));
}

main();
