/**
 * =============================================================================
 * 川畑水産 洋上PWA サービスワーカー (sw.js)
 * @version 2.8.1
 * @lastModified 2026-12-13 12:00:00 JST
 * @modifiedBy Claude
 * @note v2.8.1: 事前取得(install)に必須ファイル(boat.html・common.js・manifest・LIFF SDK)が1つでも失敗したら install を失敗させ、古いSW・古いキャッシュを残す。古いキャッシュは activate で、新しいキャッシュが揃っているのを確かめてから消す。任意のもの(他の画面・アイコン)は失敗しても続行。
 *       v2.8.0: 事前取得から tailwind CDN を外し、index/request/stock も追加(1件ずつ・失敗しても他は入る)。
 *       自サイトの JS/CSS はネットワーク優先(3秒で打ち切ってキャッシュ)、?v= 付きURLはクエリを無視せず保存。
 *       HTMLも3秒で打ち切ってキャッシュを返し、裏で取得を続けて保存。保存するのは同じサイトと LIFF SDK だけ。
 *       新しい SW が有効になったら clients に {type:'SW_UPDATED'} を送る(boat.html が「新しい版があります」を出す)。
 *       v2.2.0: 事前キャッシュを1件ずつ行う、ignoreSearch、画面ごとのフォールバック、古いキャッシュの削除。
 * =============================================================================
 */

const CACHE_NAME = 'kawabata-boat-pwa-v2.8.1';
const NETWORK_TIMEOUT_MS = 3000;
// 必須: どれか1つでも取得できなければ install 失敗(古いSWと古いキャッシュが残る)
const REQUIRED_URLS = [
  './boat.html',
  './assets/common.js?v=2.8.1',
  './manifest.json',
  'https://static.line-scdn.net/liff/edge/2/sdk.js'
];
// 任意: 失敗しても続行
const OPTIONAL_URLS = [
  './collect.html',
  './picking.html',
  './index.html',
  './request.html',
  './stock.html',
  './assets/icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // 必須が1件でも失敗したら例外 → install 失敗(skipWaiting もしない。古い版のまま動き続ける)
      await Promise.all(REQUIRED_URLS.map(async (url) => {
        const req = new Request(url, { cache: 'reload' });
        const res = await fetch(req);
        // 他サイト(LIFF SDK)は不透明な応答でも保存できる。それ以外は成功(2xx)だけ
        if (!res || !(res.ok || res.type === 'opaque')) throw new Error('precache failed: ' + url);
        await cache.put(req, res);
      }));
    } catch (err) {
      console.warn('[SW] required precache failed:', err);
      await caches.delete(CACHE_NAME); // 中途半端な新キャッシュは捨てる(古いキャッシュには触らない)
      throw err;
    }
    await Promise.all(OPTIONAL_URLS.map((url) =>
      cache.add(new Request(url, { cache: 'reload' })).catch((err) => {
        console.warn('[SW] optional precache skipped:', url, err);
      })
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // 新しいキャッシュに必須ファイルが揃っているときだけ、古いキャッシュを消す
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(REQUIRED_URLS.map((u) => cache.match(u, { ignoreSearch: false }))))
      .then((hits) => hits.every(Boolean))
      .then((complete) => complete
        ? caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
        : null)
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((list) => list.forEach((c) => c.postMessage({ type: 'SW_UPDATED', version: CACHE_NAME })))
  );
});

function fallbackPageFor(url) {
  const path = url.pathname;
  if (path.endsWith('collect.html')) return './collect.html';
  if (path.endsWith('picking.html')) return './picking.html';
  if (path.endsWith('boat.html')) return './boat.html';
  return null; // index / request / stock などは別の画面を代わりに出さず、通信エラーのままにする
}

function isLiffSdk(url) {
  return url.hostname === 'static.line-scdn.net' && url.pathname.startsWith('/liff/');
}

/**
 * ネットワーク優先。3秒で応答がなければキャッシュを返し、取得は裏で続けて保存する。
 * cacheKey: 保存するときのキー(Request か URL文字列)。lookup: キャッシュ検索の関数。
 */
function networkFirst(event, request, cacheKey, lookup, finalFallback) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => { if (!settled) { settled = true; resolve(res); } };

    const timer = setTimeout(async () => {
      const cached = await lookup();
      if (cached) done(cached); // キャッシュが無ければネットワークを待ち続ける
    }, NETWORK_TIMEOUT_MS);

    const net = fetch(request).then((response) => {
      if (response && response.ok) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone)).catch(() => {});
      }
      return response;
    });

    net.then((response) => {
      clearTimeout(timer);
      done(response);
    }).catch(async () => {
      clearTimeout(timer);
      if (settled) return;
      const cached = await lookup();
      done(cached || (finalFallback ? await finalFallback() : null) || Response.error());
    });

    // 打ち切ったあとも、取得と保存が終わるまで SW を生かす
    event.waitUntil(net.catch(() => {}));
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // POST・GAS API・LINEのAPIはキャッシュしない
  if (request.method !== 'GET' || url.hostname.includes('script.google.com') || url.hostname.includes('api.line.me')) {
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  // 保存するのは同じサイトと LIFF SDK だけ。ほかは SW を通さずブラウザに任せる
  if (!sameOrigin && !isLiffSdk(url)) return;

  // 画面(HTML): ネットワーク優先(3秒で打ち切り)
  const isPage = request.mode === 'navigate' ||
    (request.headers.get('accept') || '').includes('text/html');
  if (isPage && sameOrigin) {
    // クエリ(LIFFの liff.state など)を外したURLで保存し、次回どのURLで開いても使えるようにする
    const key = url.origin + url.pathname;
    event.respondWith(networkFirst(
      event, request, key,
      () => caches.match(request, { ignoreSearch: true }),
      () => { const fb = fallbackPageFor(url); return fb ? caches.match(fb, { ignoreSearch: true }) : null; }
    ));
    return;
  }

  // 自サイトの JS/CSS: ネットワーク優先(3秒で打ち切り)。?v= 付きはクエリを無視せずそのまま保存・照合
  if (sameOrigin && /\.(js|css)$/i.test(url.pathname)) {
    const versioned = url.searchParams.has('v');
    event.respondWith(networkFirst(
      event, request, request,
      () => caches.match(request, { ignoreSearch: !versioned }),
      null
    ));
    return;
  }

  // その他の静的ファイル(同じサイトの画像など・LIFF SDK): キャッシュがあれば即返し、裏で更新
  event.respondWith(
    caches.match(request, { ignoreSearch: sameOrigin }).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && (response.ok || response.type === 'opaque')) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => cached || Response.error());
      return cached || network;
    })
  );
});
