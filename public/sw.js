/**
 * HUMAN TOYBOX Service Worker (PWA / オフラインキャッシュ基盤)
 * - HTML / ナビゲーション: Network First（最新ビルド優先、オフライン時キャッシュ返却）
 * - 画像・ステージ・UI等の静的アセット (/assets/, .png/.jpg/.webp/.svg/.json):
 *   Network First（オンライン時は常に最新の本番画像を即座に表示し、オフライン時のみキャッシュ返却）
 * - ハッシュ付きビルドチャンク (/assets/index-*.js / .css): Cache First（URL自体が内容ハッシュで不変のため超高速）
 * - 外部API / PeerJS / CDNモデル / POST通信: パススルー（干渉しない）
 * - CACHE_VERSION は vite.config.js の本番ビルド時に毎回自動スタンプされ、旧キャッシュを完全破棄する
 */

const RAW_BUILD_STAMP = '__HTB_SW_BUILD_STAMP__';
const CACHE_VERSION = RAW_BUILD_STAMP.startsWith('__HTB_') ? 'human-toybox-dev' : RAW_BUILD_STAMP;
const CORE_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/privacy.html',
  '/privacy_lang.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('human-toybox-') && k !== CACHE_VERSION)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // HTMLナビゲーションは Network First
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
    );
    return;
  }

  // Viteハッシュ付きJS/CSSチャンク（URL自体が内容ハッシュで一意）のみ Cache First
  if (/^\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|css)$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res && res.ok && res.status === 200) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      })
    );
    return;
  }

  // 画像・音声・JSON・アイコン等の非ハッシュ静的アセットは Network First（スマホPWAでの旧画像滞留を恒久防止！）
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/privacy_lang.js' ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.jpg') ||
    url.pathname.endsWith('.webp') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.json')
  ) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || new Response('', { status: 504 })))
    );
  }
});
