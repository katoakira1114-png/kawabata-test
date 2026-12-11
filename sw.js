/**
 * =============================================================================
 * 川畑水産 洋上PWA サービスワーカー (sw.js)
 * @version 2.2.0
 * @lastModified 2026-12-11 15:00:00 JST
 * @modifiedBy Claude
 * @note v2.2.0: 事前キャッシュを1件ずつ行う(1件の失敗で全滅しない)、LIFFが付けるクエリ付きURLでも圏外で開ける(ignoreSearch)、
 *       画面ごとのフォールバック、古いキャッシュの削除。 v2.1.0: Network First + Cache Fallback
 * =============================================================================
 */

const CACHE_NAME = 'kawabata-boat-pwa-v2.2.0';
// 洋上で使う画面と、その表示に必要なもの
const PRECACHE_URLS = [
  './boat.html',
  './collect.html',
  './picking.html',
  './assets/common.js',
  './manifest.json',
  'https://cdn.tailwindcss.com',
  'https://static.line-scdn.net/liff/edge/2/sdk.js'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(PRECACHE_URLS.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
          console.warn('[SW] precache skipped:', url, err);
        })
      ))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

function fallbackPageFor(url) {
  const path = url.pathname;
  if (path.endsWith('collect.html')) return './collect.html';
  if (path.endsWith('picking.html')) return './picking.html';
  return './boat.html';
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // POST・GAS API・LINEのAPIはキャッシュしない(データは画面側の localStorage とオフラインキューで扱う)
  if (request.method !== 'GET' || url.hostname.includes('script.google.com') || url.hostname.includes('api.line.me')) {
    return;
  }

  // 画面(HTML): ネットワーク優先、圏外ならキャッシュ
  const isPage = request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');
  if (isPage) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.origin === self.location.origin) {
            const clone = response.clone();
            // クエリ(LIFFの liff.state など)を外したURLで保存し、次回どのURLで開いても使えるようにする
            caches.open(CACHE_NAME).then((cache) => cache.put(url.origin + url.pathname, clone));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          return caches.match(fallbackPageFor(url), { ignoreSearch: true });
        })
    );
    return;
  }

  // 静的ファイル: キャッシュがあれば即返し、裏で最新に更新
  event.respondWith(
    caches.match(request, { ignoreSearch: url.origin === self.location.origin }).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && (response.ok || response.type === 'opaque')) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
