/**
 * =============================================================================
 * 川畑水産 洋上PWA サービスワーカー (sw.js)
 * @version 2.9.2
 * @lastModified 2026-12-26 21:00:00 JST
 * @modifiedBy Claude
 * @note v2.9.2: 版 2.9.2(キャッシュ名 kawabata-boat-pwa-v2.9.2)。 旧 v2.9.1: 版(キャッシュ名・common.js?v=)のみ更新。
 *       v2.9.0: HTML を裏で保存するときは、その HTML が読む ?v= 付きの JS/CSS も取り、全部そろったときだけ差し替える。?v= 付きがキャッシュに無ければ、クエリを無視して手元の版を返す。
 *       LIFF SDK は任意(取れたら入れる)。admin.html を任意の事前取得に追加。
 *       v2.8.1: 事前取得(install)に必須ファイル(boat.html・common.js・manifest・LIFF SDK)が1つでも失敗したら install を失敗させ、古いSW・古いキャッシュを残す。古いキャッシュは activate で、新しいキャッシュが揃っているのを確かめてから消す。任意のもの(他の画面・アイコン)は失敗しても続行。
 *       v2.8.0: 事前取得から tailwind CDN を外し、index/request/stock も追加(1件ずつ・失敗しても他は入る)。
 *       自サイトの JS/CSS はネットワーク優先(3秒で打ち切ってキャッシュ)、?v= 付きURLはクエリを無視せず保存。
 *       HTMLも3秒で打ち切ってキャッシュを返し、裏で取得を続けて保存。保存するのは同じサイトと LIFF SDK だけ。
 *       新しい SW が有効になったら clients に {type:'SW_UPDATED'} を送る(boat.html が「新しい版があります」を出す)。
 *       v2.2.0: 事前キャッシュを1件ずつ行う、ignoreSearch、画面ごとのフォールバック、古いキャッシュの削除。
 * =============================================================================
 */

const CACHE_NAME = 'kawabata-boat-pwa-v2.9.2';
const NETWORK_TIMEOUT_MS = 3000;
// 必須: どれか1つでも取得できなければ install 失敗(古いSWと古いキャッシュが残る)
const REQUIRED_URLS = [
  './boat.html',
  './assets/common.js?v=2.9.2',
  './manifest.json'
];
// 任意: 失敗しても続行
const OPTIONAL_URLS = [
  './collect.html',
  './picking.html',
  './index.html',
  './request.html',
  './stock.html',
  './admin.html',
  './assets/icons/icon-192.png'
];
// 任意(他サイト): LINE の SDK。取れないサイト設定でも install は止めない
const LIFF_SDK_URL = 'https://static.line-scdn.net/liff/edge/2/sdk.js';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      // 必須が1件でも失敗したら例外 → install 失敗(skipWaiting もしない。古い版のまま動き続ける)
      await Promise.all(REQUIRED_URLS.map(async (url) => {
        const req = new Request(url, { cache: 'reload' });
        const res = await fetch(req);
        if (!res || !res.ok) throw new Error('precache failed: ' + url);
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
    await precacheLiff(cache);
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

// LIFF SDK: まず通常の取得、だめなら no-cors(不透明な応答)。どちらもだめなら入れずに進む
async function precacheLiff(cache) {
  const tries = [{ cache: 'reload' }, { mode: 'no-cors', cache: 'reload' }];
  for (const opt of tries) {
    try {
      const req = new Request(LIFF_SDK_URL, opt);
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) { await cache.put(req, res); return; }
    } catch (err) {
      console.warn('[SW] LIFF SDK precache skipped:', err);
    }
  }
}

/**
 * HTML を保存する。その HTML が読む同じサイトの ?v= 付き JS/CSS がキャッシュに無ければ先に取り、
 * 全部そろったときだけ(JS を入れてから)HTML を差し替える。そろわなければ古い HTML と古い JS の組を残す
 */
async function savePage(cacheKey, response) {
  const cache = await caches.open(CACHE_NAME);
  const html = await response.clone().text();
  const re = /<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+\.(?:js|css)\?v=[^"']+)["']/gi;
  const wanted = [];
  let m;
  while ((m = re.exec(html))) {
    const u = new URL(m[1], cacheKey);
    if (u.origin === self.location.origin && wanted.indexOf(u.href) < 0) wanted.push(u.href);
  }
  const fetched = [];
  for (const href of wanted) {
    if (await cache.match(href)) continue;
    const res = await fetch(href, { cache: 'no-cache' });
    if (!res || !res.ok) return;
    fetched.push([href, res]);
  }
  for (const [href, res] of fetched) await cache.put(href, res);
  await cache.put(cacheKey, response);
}

function isLiffSdk(url) {
  return url.hostname === 'static.line-scdn.net' && url.pathname.startsWith('/liff/');
}

/**
 * ネットワーク優先。3秒で応答がなければキャッシュを返し、取得は裏で続けて保存する。
 * cacheKey: 保存するときのキー(Request か URL文字列)。lookup: キャッシュ検索の関数。save: 保存のしかた(省略は put)。
 */
function networkFirst(event, request, cacheKey, lookup, finalFallback, save) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (res) => { if (!settled) { settled = true; resolve(res); } };

    const timer = setTimeout(async () => {
      const cached = await lookup();
      if (cached) done(cached); // キャッシュが無ければネットワークを待ち続ける
    }, NETWORK_TIMEOUT_MS);

    let saving = Promise.resolve();
    const net = fetch(request).then((response) => {
      if (response && response.ok) {
        const clone = response.clone();
        saving = (save ? save(cacheKey, clone) : caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone))).catch(() => {});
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
    event.waitUntil(net.then(() => saving).catch(() => {}));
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
      () => { const fb = fallbackPageFor(url); return fb ? caches.match(fb, { ignoreSearch: true }) : null; },
      savePage
    ));
    return;
  }

  // 自サイトの JS/CSS: ネットワーク優先(3秒で打ち切り)。保存は ?v= ごと。
  // ?v= 付きがキャッシュに無ければ、クエリを無視して手元の版を返す(古くても、画面が動かないよりよい)
  if (sameOrigin && /\.(js|css)$/i.test(url.pathname)) {
    event.respondWith(networkFirst(
      event, request, request,
      async () => (await caches.match(request)) || (await caches.match(request, { ignoreSearch: true })),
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
