/**
 * 本番デプロイ自動検証＆失敗即時検知スクリプト (npm run verify:deploy)
 *
 * 1. 指定コミット（既定: git HEAD）の Cloudflare Pages / GitHub Actions チェック完了を待機・監視
 * 2. failure / cancelled / timed_out を検知したら即座にログURL＆原因切り分け案内を出して exit 1
 * 3. Cloudflare Pages が success になった後、本番URL (https://human-toybox.pages.dev/) を no-cache 取得し、
 *    ローカル dist/index.html の JS/CSS バンドルハッシュ一致 ＆ sw.js スタンプ更新を検証
 *
 * Usage:
 *   node scripts/verify_deploy.mjs [--sha=<commit_sha>] [--timeout=240] [--skip-dist-match]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const REPO = 'geeter555/human-toybox';
const PROD_URL = 'https://human-toybox.pages.dev';

function parseArgs(argv) {
  const opts = {
    sha: '',
    timeoutSec: 240,
    pollSec: 8,
    skipDistMatch: false
  };
  for (const arg of argv) {
    if (arg.startsWith('--sha=')) opts.sha = arg.slice('--sha='.length).trim();
    else if (arg.startsWith('--timeout=')) opts.timeoutSec = Math.max(30, Number(arg.slice('--timeout='.length)) || 240);
    else if (arg.startsWith('--poll=')) opts.pollSec = Math.max(3, Number(arg.slice('--poll='.length)) || 8);
    else if (arg === '--skip-dist-match') opts.skipDistMatch = true;
  }
  return opts;
}

function getHeadSha() {
  const gitCandidates = [
    'git',
    'C:\\Program Files\\Git\\cmd\\git.exe',
    'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
  ];
  for (const bin of gitCandidates) {
    try {
      return execFileSync(bin, ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch (_) {}
  }
  throw new Error('git rev-parse HEAD に失敗しました。--sha=<commit_sha> を指定してください。');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractBundles(html) {
  const js = (html.match(/assets\/index-[^"'<>]+\.js/) || [])[0] || '';
  const css = (html.match(/assets\/index-[^"'<>]+\.css/) || [])[0] || '';
  return { js, css };
}

function extractSwStamp(swSource) {
  const m = swSource.match(/RAW_BUILD_STAMP\s*=\s*['"]([^'"]+)['"]/);
  return m ? m[1] : '';
}

function extractLogUrl(summary = '') {
  const m = summary.match(/\(https:\/\/dash\.cloudflare\.com\/[^)]+\)/);
  return m ? m[0].slice(1, -1) : '';
}

async function fetchCheckRuns(sha) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/commits/${sha}/check-runs`, {
    headers: {
      'User-Agent': 'human-toybox-verify-deploy',
      Accept: 'application/vnd.github+json'
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    throw new Error(`GitHub check-runs API HTTP ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data.check_runs) ? data.check_runs : [];
}

async function fetchLiveDeployState() {
  const bust = Date.now();
  const [htmlRes, swRes] = await Promise.all([
    fetch(`${PROD_URL}/?t=${bust}`, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: AbortSignal.timeout(15000)
    }),
    fetch(`${PROD_URL}/sw.js?t=${bust}`, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: AbortSignal.timeout(15000)
    })
  ]);
  if (!htmlRes.ok) throw new Error(`本番HTML取得失敗: HTTP ${htmlRes.status}`);
  const html = await htmlRes.text();
  const sw = swRes.ok ? await swRes.text() : '';
  return {
    status: htmlRes.status,
    bundles: extractBundles(html),
    swStamp: extractSwStamp(sw),
    htmlLength: html.length
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const sha = opts.sha || getHeadSha();
  const shortSha = sha.slice(0, 7);

  console.log(`=== HUMAN TOYBOX 本番デプロイ自動検証 (${shortSha}) ===`);
  console.log(`対象コミット: ${sha}`);
  console.log(`監視先: Cloudflare Pages (${PROD_URL})`);

  // ローカル dist/index.html の期待バンドルハッシュを取得
  const distHtmlPath = path.join(ROOT, 'dist', 'index.html');
  let expectedBundles = null;
  if (!opts.skipDistMatch && fs.existsSync(distHtmlPath)) {
    expectedBundles = extractBundles(fs.readFileSync(distHtmlPath, 'utf8'));
    console.log(`ローカル最新 dist: JS=${expectedBundles.js} | CSS=${expectedBundles.css}`);
  }

  // Step 1: Cloudflare Pages check-run の完了を待機
  const deadline = Date.now() + opts.timeoutSec * 1000;
  let cfRun = null;
  let allRuns = [];
  let pollCount = 0;

  while (Date.now() < deadline) {
    pollCount++;
    try {
      allRuns = await fetchCheckRuns(sha);
      cfRun = allRuns.find((r) => /cloudflare pages/i.test(r.name || ''));
      if (cfRun) {
        console.log(`  [${pollCount}] Cloudflare Pages: status=${cfRun.status} conclusion=${cfRun.conclusion || '-'}`);
        if (cfRun.status === 'completed') break;
      } else {
        console.log(`  [${pollCount}] Cloudflare Pages チェック登録待ち... (${allRuns.length} runs)`);
      }
    } catch (err) {
      console.warn(`  [${pollCount}] チェック取得リトライ: ${err.message}`);
    }
    await sleep(opts.pollSec * 1000);
  }

  // 併走CI（GitHub Actions等）の状況もサマリー出力
  const otherRuns = allRuns.filter((r) => r !== cfRun);
  for (const r of otherRuns) {
    console.log(`  [併走CI] ${r.name}: status=${r.status} conclusion=${r.conclusion || '-'} ${r.html_url || ''}`);
  }

  if (!cfRun || cfRun.status !== 'completed') {
    console.error(`\n[FAIL] Cloudflare Pages のデプロイ完了が ${opts.timeoutSec} 秒以内に確認できませんでした。`);
    process.exit(1);
  }

  if (cfRun.conclusion !== 'success') {
    const logUrl = extractLogUrl(cfRun.output?.summary || '');
    console.error(`\n[FAIL] Cloudflare Pages ビルド失敗を検知しました！ (conclusion=${cfRun.conclusion}, sha=${shortSha})`);
    if (logUrl) console.error(`  Cloudflare ログURL: ${logUrl}`);
    const failedCi = otherRuns.find((r) => r.conclusion && r.conclusion !== 'success');
    if (failedCi?.html_url) console.error(`  GitHub Actions 詳細ログ: ${failedCi.html_url}`);
    console.error('  対処ガイド:');
    console.error('   1) `npm run test:all` を複数回実行し、ランダム系 Flaky テストがないか確認');
    console.error('   2) GitHub Actions ログ（Linux / Node.js 環境）で正確なエラー箇所を確認');
    console.error('   3) 修正コミットを push 後、再度 `npm run verify:deploy` で成功を確認');
    process.exit(1);
  }

  // Step 2: 本番実URLの配信ハッシュ＆SWスタンプ一致確認（エッジ反映待ち最大40秒リトライ）
  console.log('\n[PASS] Cloudflare Pages ビルド成功！本番実URLの配信内容を検証します...');
  let live = null;
  let matched = false;
  for (let attempt = 1; attempt <= 6; attempt++) {
    live = await fetchLiveDeployState();
    const jsOk = !expectedBundles?.js || live.bundles.js === expectedBundles.js;
    const cssOk = !expectedBundles?.css || live.bundles.css === expectedBundles.css;
    const swOk = Boolean(live.swStamp) && !live.swStamp.startsWith('__HTB_');
    console.log(`  [配信確認 ${attempt}/6] JS=${live.bundles.js} (${jsOk ? '一致' : '待機'}) | CSS=${live.bundles.css} (${cssOk ? '一致' : '待機'}) | SW=${live.swStamp || 'N/A'}`);
    if (jsOk && cssOk && swOk) {
      matched = true;
      break;
    }
    await sleep(7000);
  }

  if (!matched) {
    console.error('\n[FAIL] Cloudflare Pages は success でしたが、本番URLの配信バンドルまたはSWスタンプが最新ビルドと一致しませんでした！');
    if (expectedBundles) {
      console.error(`  期待: JS=${expectedBundles.js} / CSS=${expectedBundles.css}`);
    }
    if (live) {
      console.error(`  実測: JS=${live.bundles.js} / CSS=${live.bundles.css} / SW=${live.swStamp}`);
    }
    process.exit(1);
  }

  console.log(`\n[PASS] 本番デプロイ完全検証OK！ (${shortSha} -> ${PROD_URL})`);
  console.log(`  配信JS : ${live.bundles.js}`);
  console.log(`  配信CSS: ${live.bundles.css}`);
  console.log(`  SW版数 : ${live.swStamp}`);
}

main().catch((err) => {
  console.error(`\n[FAIL] デプロイ検証中に予期せぬエラー: ${err.message}`);
  process.exit(1);
});
