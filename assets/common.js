/**
 * =============================================================================
 * 川畑水産 システム共通ライブラリ (assets/common.js)
 * @version 2.3.0
 * @lastModified 2026-12-11 15:00:00 JST
 * @modifiedBy Claude
 * @note v2.3.0: サーバーとの食い違いを解消(verifySession/staffLogout, user/staff, code/deviceCode)、エラーコード3種(AUTH_REQUIRED/SESSION_EXPIRED/FORBIDDEN)での誘導、保存済みセッションは即時に画面を開き裏で確認(圏外・低速でも待たない)、取り消しトースト showToast、二重送信防止ID newClientId、端末コード表示モーダル。 v2.2.0: 本番/テスト環境の自動切替(hostname判定)・テスト環境バッジ・LIFF未設定時のガード。 v2.1.0: セキュリティ刷新: LINE IDトークン検証 / スタッフセッショントークン / デフォルト拒否API
 * =============================================================================
 */

(function (window) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. 環境設定・識別子定数
  // ---------------------------------------------------------------------------
  // 本番サイト(GitHub Pages)かどうか。それ以外(テスト用ホスト・localhost等)はテスト環境として扱う
  const IS_PROD_SITE = location.hostname === 'kawabatasuisanyaeyama.github.io';

  // テスト用GAS WebアプリURLのプレースホルダ(後で実URLに置換する)
  const TEST_GAS_API_URL = "https://script.google.com/macros/s/AKfycbwbzj-gJtasO4RsehJTIs7HwPilKQCfbsv2HxgGLW5WmhHvQe8SBpNupIBClCTD6OMO/exec";

  const KawabataConfig = {
    // 環境 ('production' | 'test')
    ENV: IS_PROD_SITE ? 'production' : 'test',

    // GAS Web App エンドポイント (本番 / テスト自動切替)
    GAS_API_URL: IS_PROD_SITE
      ? "https://script.google.com/macros/s/AKfycbxIYsPdreUjaOFutfshhQIwOLb_Ke1JprcDZj_LAT9oZnc-l-3jZLsPAsFd_QdQJAQ4eA/exec"
      : TEST_GAS_API_URL,

    // 顧客用 LINE LIFF ID (index.html / request.html)
    // ※本番IDの13文字目は大文字 "I"
    LIFF_ID_CUSTOMER: IS_PROD_SITE ? "2011871129-P4IflaGc" : "2012844578-E76qlb19",

    // 社内スタッフ用 LINE LIFF ID (picking / stock / boat / collect)
    LIFF_ID_STAFF: IS_PROD_SITE ? "2011871129-P4IflaGc" : "2012844578-E76qlb19",

    // 公式LINEアカウントID
    OFFICIAL_LINE_ID: "@721pyqfn",

    // ストレージキー
    STORAGE_KEYS: {
      STAFF_SESSION_TOKEN: 'kawabata_staff_session_token',
      STAFF_USER_INFO: 'kawabata_staff_user_info',
      CATALOG_CACHE: 'kawabata_catalog_cache_v1',
      CART_CACHE: 'kawabata_cart_cache_v1',
      NG_DATES_CACHE: 'kawabata_ng_dates_v1',
      BOAT_ORDERS: 'kawabata_boat_orders_v1',
      COLLECT_QUEUE: 'kawabata_collect_sync_queue_v1'
    }
  };

  // ---------------------------------------------------------------------------
  // 2. セキュリティ・XSSサニタイズ関数
  // ---------------------------------------------------------------------------
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // URLパラメータ等からのデバッグモード判定 (?debug=1)
  function isDebugMode() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('debug') === '1';
    } catch (e) {
      return false;
    }
  }

  // 安全なデバッグログ（本番では出力抑止）
  function debugLog(...args) {
    if (isDebugMode()) {
      console.log('[DEBUG]', ...args);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. API通信ラッパー (POST / text/plain によるプリフライト回避・トークン自動付与)
  // ---------------------------------------------------------------------------
  /**
   * @param {string} action - APIアクション名
   * @param {object} payload - 送信データ
   * @param {object} options - { auth: 'customer' | 'staff' | 'public', timeout: 30000 }
   * @returns {Promise<object>}
   */
  async function apiCall(action, payload = {}, options = {}) {
    const authType = options.auth || 'customer';
    const timeoutMs = options.timeout || 30000;

    const requestBody = Object.assign({}, payload, { action: action });

    // 認証トークンの付与
    if (authType === 'customer') {
      let idToken = null;
      if (typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
        try {
          idToken = liff.getIDToken();
        } catch (e) {
          debugLog('Failed to get ID token:', e);
        }
      }
      requestBody.idToken = idToken || "";
    } else if (authType === 'staff') {
      const sessionToken = localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN) || "";
      requestBody.sessionToken = sessionToken;
    }

    debugLog(`[apiCall] action=${action}, authType=${authType}`);

    // fetchタイムアウト制御
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(KawabataConfig.GAS_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8' // CORSプリフライト回避
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`HTTPエラー ${res.status}`);
      }

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch (parseErr) {
        throw new Error("サーバーからの応答を解析できませんでした。");
      }

      // 共通認証エラーハンドリング
      if (data && data.status === 'error') {
        if (data.code === 'AUTH_REQUIRED' || data.code === 'SESSION_EXPIRED') {
          if (!options.silentAuth) handleAuthFailure(authType, data);
        } else if (data.code === 'FORBIDDEN' && authType === 'staff' && !options.silentAuth) {
          showToast(data.message || 'この操作の権限がありません。', { type: 'error' });
        }
      }

      return data;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error("通信がタイムアウトしました。電波の良い場所でお試しください。");
      }
      throw err;
    }
  }

  // 認証失敗時のハンドリング
  let customerReloginShown = false;
  function handleAuthFailure(authType, errorResponse) {
    debugLog('[handleAuthFailure]', authType, errorResponse);
    if (authType === 'customer') {
      // 顧客画面: LIFFログインへ誘導(同じ画面で何度も聞かない)
      if (customerReloginShown) return;
      customerReloginShown = true;
      if (!KawabataConfig.LIFF_ID_CUSTOMER) {
        alert("テスト用LIFF未設定のためLINEログインできません");
      } else if (typeof liff !== 'undefined' && liff.login) {
        showToast("LINEの認証の有効期限が切れました。", {
          type: 'error',
          duration: 0,
          actionLabel: 'LINEで再ログイン',
          onAction: function () {
            try { liff.logout(); } catch (e) {}
            liff.login({ redirectUri: window.location.href });
          }
        });
      }
    } else if (authType === 'staff') {
      // 社内画面: セッショントークンを破棄してログインモーダル表示
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);
      showStaffLoginModal("セッションの有効期限が切れたか、無効化されました。再ログインしてください。");
    }
  }

  // ---------------------------------------------------------------------------
  // 4. 社内スタッフ用認証・端末管理UIコンポーネント
  // ---------------------------------------------------------------------------
  let staffAuthCallback = null;

  /**
   * 社内画面初期化時に呼び出す認証ガード
   * @param {string} requiredRole - 'shipping' | 'stock' | 'boat' | 'admin'
   * @param {function} onAuthenticated - 認証成功時のコールバック (userInfo)
   */
  // LIFF初期化(スタッフ用)。1回だけ実行し、以降は同じPromiseを返す
  let staffLiffPromise = null;
  function ensureLiff(liffId) {
    if (staffLiffPromise) return staffLiffPromise;
    if (typeof liff === 'undefined' || !liffId) {
      return Promise.resolve(false);
    }
    staffLiffPromise = Promise.race([
      liff.init({ liffId: liffId }).then(() => true),
      new Promise((_, reject) => setTimeout(() => reject(new Error('LINE連携の初期化がタイムアウトしました')), 10000))
    ]).catch((e) => {
      console.warn('[ensureLiff] init failed:', e);
      staffLiffPromise = null; // 次回再試行できるようにする
      throw e;
    });
    return staffLiffPromise;
  }

  async function initStaffAuth(requiredRole, onAuthenticated) {
    staffAuthCallback = onAuthenticated;

    // 既にローカルにセッショントークンがあるか確認
    const sessionToken = localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
    const userInfoRaw = localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);

    if (sessionToken && userInfoRaw) {
      let userInfo = null;
      try { userInfo = JSON.parse(userInfoRaw); } catch (e) { userInfo = null; }
      if (userInfo) {
        // 保存済みのセッションがあれば、すぐ画面を開く(圏外や回線が遅いときに待たせない)。
        // 有効かどうかは裏で確認し、無効なら apiCall がログイン画面を出す。
        if (typeof onAuthenticated === 'function') onAuthenticated(userInfo);
        if (navigator.onLine) {
          apiCall('verifySession', {}, { auth: 'staff' })
            .then(res => {
              if (res && res.status === 'success' && res.user) {
                localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO, JSON.stringify(res.user));
              }
            })
            .catch(e => debugLog('verifySession network error (offline use permitted):', e));
        }
        // LINE SDK の初期化は裏で行う(再ログイン時に使う)
        ensureLiff(KawabataConfig.LIFF_ID_STAFF).catch(() => {});
        return;
      }
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);
    }

    // LINEログイン前にLIFFを初期化(失敗しても共有コード認証などは使えるよう継続)
    try { await ensureLiff(KawabataConfig.LIFF_ID_STAFF); } catch (e) {}

    // 未認証ならログインモーダルを表示
    showStaffLoginModal();
  }

  // スタッフ用ログインモーダルのDOM生成と表示
  function showStaffLoginModal(errorMessage = "") {
    let modal = document.getElementById('kawabata-staff-auth-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'kawabata-staff-auth-modal';
      modal.innerHTML = `
        <style>
          #kawabata-staff-auth-modal {
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(4px);
            display: flex; align-items: center; justify-content: center;
            z-index: 99999; padding: 16px; font-family: -apple-system, sans-serif;
          }
          .kawabata-auth-card {
            background: #ffffff; width: 100%; max-width: 400px;
            border-radius: 14px; padding: 24px 20px; box-shadow: 0 10px 25px rgba(0,0,0,0.25);
            text-align: center;
          }
          .kawabata-auth-title { font-size: 1.15rem; font-weight: bold; color: #005bac; margin-bottom: 4px; }
          .kawabata-auth-sub { font-size: 0.8rem; color: #64748b; margin-bottom: 18px; }
          .kawabata-auth-err { background: #fee2e2; border: 1px solid #fca5a5; color: #dc2626; font-size: 0.78rem; padding: 8px 10px; border-radius: 6px; margin-bottom: 14px; text-align: left; }
          .kawabata-auth-btn-line {
            width: 100%; background: #06c755; color: #fff; border: none; border-radius: 8px;
            padding: 13px; font-size: 0.95rem; font-weight: bold; cursor: pointer; display: flex;
            align-items: center; justify-content: center; gap: 8px; margin-bottom: 16px;
          }
          .kawabata-auth-divider { display: flex; align-items: center; color: #94a3b8; font-size: 0.75rem; margin-bottom: 16px; }
          .kawabata-auth-divider::before, .kawabata-auth-divider::after { content: ""; flex: 1; height: 1px; background: #e2e8f0; }
          .kawabata-auth-divider span { padding: 0 8px; }
          .kawabata-code-input {
            width: 100%; padding: 11px; font-size: 1.2rem; font-weight: bold; letter-spacing: 4px;
            text-align: center; border: 1.5px solid #cbd5e1; border-radius: 8px; margin-bottom: 10px;
            box-sizing: border-box; outline: none;
          }
          .kawabata-code-input:focus { border-color: #005bac; }
          .kawabata-auth-btn-code {
            width: 100%; background: #005bac; color: #fff; border: none; border-radius: 8px;
            padding: 11px; font-size: 0.88rem; font-weight: bold; cursor: pointer;
          }
        </style>
        <div class="kawabata-auth-card">
          <div style="font-size: 2.2rem; margin-bottom: 4px;">🔐</div>
          <div class="kawabata-auth-title">川畑水産 社内認証</div>
          <div class="kawabata-auth-sub">社内スタッフ専用コンソールへのアクセス認証</div>

          <div id="kawabata-auth-error-box" class="kawabata-auth-err" style="${errorMessage ? '' : 'display:none;'}">
            ${escapeHtml(errorMessage)}
          </div>

          <!-- LINEログイン -->
          <button type="button" class="kawabata-auth-btn-line" id="btn-staff-line-login">
            <svg viewBox="0 0 24 24" width="20" height="20"><path fill="#fff" d="M12 2C6.48 2 2 5.92 2 10.76c0 3.1 1.83 5.83 4.67 7.27-.2.74-.75 2.68-.86 3.09-.13.51.19.5.39.37.16-.1 2.22-1.52 3.12-2.14.88.13 1.77.2 2.68.2 5.52 0 10-3.92 10-8.76S17.52 2 12 2z"/></svg>
            LINEでスタッフログイン
          </button>

          <div class="kawabata-auth-divider"><span>または共有端末コード</span></div>

          <!-- 共有端末コード入力 -->
          <div>
            <input type="text" id="kawabata-shared-code" class="kawabata-code-input" placeholder="6桁コード" maxlength="6" inputmode="numeric">
            <button type="button" class="kawabata-auth-btn-code" id="btn-staff-code-login">
              端末登録コードで認証 (出荷専用)
            </button>
          </div>
          <div style="font-size: 0.72rem; color: #94a3b8; margin-top: 12px; line-height: 1.4;">
            ※作業場共有タブレット等は、管理者が発行した6桁コードでログインできます（10分有効）。
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      // イベントリスナー設定
      document.getElementById('btn-staff-line-login').addEventListener('click', execStaffLineLogin);
      document.getElementById('btn-staff-code-login').addEventListener('click', execSharedCodeLogin);
    } else {
      modal.style.display = 'flex';
      const errBox = document.getElementById('kawabata-auth-error-box');
      if (errBox) {
        if (errorMessage) {
          errBox.innerText = errorMessage;
          errBox.style.display = 'block';
        } else {
          errBox.style.display = 'none';
        }
      }
    }
  }

  // スタッフLINEログイン実行
  async function execStaffLineLogin() {
    if (!KawabataConfig.LIFF_ID_STAFF) {
      const errBox0 = document.getElementById('kawabata-auth-error-box');
      if (errBox0) {
        errBox0.innerText = "テスト用LIFF未設定のためLINEログインできません";
        errBox0.style.display = 'block';
      }
      alert("テスト用LIFF未設定のためLINEログインできません");
      return;
    }
    if (typeof liff === 'undefined') {
      alert("LINE SDKの読み込みに失敗しました。ページを再読み込みしてください。");
      return;
    }
    try {
      await ensureLiff(KawabataConfig.LIFF_ID_STAFF);
      if (!liff.isLoggedIn()) {
        liff.login({ redirectUri: window.location.href });
        return;
      }
      const idToken = liff.getIDToken();
      if (!idToken) {
        liff.login({ redirectUri: window.location.href });
        return;
      }

      // GASへスタッフログインリクエスト
      const res = await apiCall('staffLogin', { idToken: idToken }, { auth: 'public' });
      if (res.status === 'success' && res.sessionToken) {
        localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN, res.sessionToken);
        const loginUser = res.user || res.staff || { name: 'スタッフ', role: '' };
        localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO, JSON.stringify(loginUser));
        document.getElementById('kawabata-staff-auth-modal').style.display = 'none';
        if (typeof staffAuthCallback === 'function') staffAuthCallback(loginUser);
      } else {
        const errBox = document.getElementById('kawabata-auth-error-box');
        if (errBox) {
          errBox.innerText = res.message || "スタッフマスタに登録されていないか、無効化されています。";
          errBox.style.display = 'block';
        }
      }
    } catch (e) {
      alert("ログイン処理中にエラーが発生しました: " + e.message);
    }
  }

  // 共有端末コードログイン実行
  async function execSharedCodeLogin() {
    const codeInput = document.getElementById('kawabata-shared-code');
    const code = codeInput ? codeInput.value.trim() : '';
    if (!code || code.length !== 6) {
      alert("6桁の登録コードを入力してください。");
      return;
    }

    try {
      const res = await apiCall('registerSharedDevice', { deviceCode: code }, { auth: 'public' });
      if (res.status === 'success' && res.sessionToken) {
        localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN, res.sessionToken);
        const loginUser = res.user || res.staff || { name: 'スタッフ', role: '' };
        localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO, JSON.stringify(loginUser));
        document.getElementById('kawabata-staff-auth-modal').style.display = 'none';
        if (typeof staffAuthCallback === 'function') staffAuthCallback(loginUser);
      } else {
        const errBox = document.getElementById('kawabata-auth-error-box');
        if (errBox) {
          errBox.innerText = res.message || "コードが無効か、有効期限が切れています。";
          errBox.style.display = 'block';
        }
      }
    } catch (e) {
      alert("コード認証中にエラーが発生しました: " + e.message);
    }
  }

  // 管理者向け: 共有端末登録コードの発行モーダル/API
  async function issueSharedDeviceCode() {
    try {
      const res = await apiCall('issueDeviceCode', {}, { auth: 'staff' });
      if (res.status === 'success') {
        showDeviceCodeModal(res.deviceCode || res.code, res.expiresInSec || 600);
      } else if (res.code !== 'AUTH_REQUIRED' && res.code !== 'SESSION_EXPIRED') {
        alert("コード発行に失敗しました: " + (res.message || '管理者権限が必要です'));
      }
    } catch (e) {
      alert("通信エラー: " + e.message);
    }
  }

  // スタッフログアウト(サーバー側でもこの端末のトークンを失効させる)
  async function staffLogout() {
    if (confirm("この端末からログアウトしますか？")) {
      const sessionToken = localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      if (sessionToken) {
        try { await apiCall('staffLogout', {}, { auth: 'staff', silentAuth: true, timeout: 8000 }); } catch (e) {}
      }
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);
      location.reload();
    }
  }

  // 共有端末コードを大きく表示するモーダル(残り時間つき)
  function showDeviceCodeModal(code, expiresInSec) {
    const old = document.getElementById('kawabata-device-code-modal');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'kawabata-device-code-modal';
    wrap.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.85);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,sans-serif;';
    wrap.innerHTML = '<div style="background:#fff;border-radius:14px;padding:24px 20px;max-width:360px;width:100%;text-align:center;">' +
      '<div style="font-weight:bold;color:#005bac;margin-bottom:6px;">共有端末の登録コード</div>' +
      '<div style="font-size:.8rem;color:#64748b;margin-bottom:14px;">作業場の端末で「端末登録コード」に入力してください（1回限り）</div>' +
      '<div style="font-size:2.6rem;font-weight:900;letter-spacing:8px;color:#0f172a;margin-bottom:8px;">' + escapeHtml(code) + '</div>' +
      '<div id="kawabata-device-code-timer" style="font-size:.85rem;color:#dc2626;margin-bottom:16px;"></div>' +
      '<button type="button" id="kawabata-device-code-close" style="width:100%;background:#005bac;color:#fff;border:none;border-radius:8px;padding:12px;font-weight:bold;">閉じる</button></div>';
    document.body.appendChild(wrap);
    const end = Date.now() + expiresInSec * 1000;
    const timerEl = document.getElementById('kawabata-device-code-timer');
    const tick = () => {
      const left = Math.max(0, Math.round((end - Date.now()) / 1000));
      timerEl.textContent = left > 0 ? `有効期限まで ${Math.floor(left / 60)}分${String(left % 60).padStart(2, '0')}秒` : '有効期限が切れました。もう一度発行してください。';
      if (left <= 0) clearInterval(iv);
    };
    const iv = setInterval(tick, 1000);
    tick();
    document.getElementById('kawabata-device-code-close').addEventListener('click', () => { clearInterval(iv); wrap.remove(); });
  }

  /**
   * 画面下に短いお知らせを出す。取り消しボタン付きにもできる。
   * @param {string} message
   * @param {object} opts { type: 'info'|'success'|'error', duration: ms(0で出しっぱなし), actionLabel, onAction }
   */
  function showToast(message, opts = {}) {
    let box = document.getElementById('kawabata-toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kawabata-toast-box';
      box.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483646;display:flex;flex-direction:column;gap:8px;width:min(94vw,440px);pointer-events:none;';
      document.body.appendChild(box);
    }
    const colors = { info: '#1e293b', success: '#15803d', error: '#b91c1c' };
    const t = document.createElement('div');
    t.style.cssText = `pointer-events:auto;background:${colors[opts.type] || colors.info};color:#fff;border-radius:12px;padding:12px 14px;font-size:15px;font-weight:bold;display:flex;align-items:center;gap:10px;box-shadow:0 6px 20px rgba(0,0,0,.3);`;
    const msg = document.createElement('div');
    msg.style.cssText = 'flex:1;line-height:1.4;';
    msg.textContent = message;
    t.appendChild(msg);
    let closed = false;
    const close = () => { if (!closed) { closed = true; t.remove(); } };
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = opts.actionLabel;
      btn.style.cssText = 'background:#fff;color:#0f172a;border:none;border-radius:8px;padding:10px 14px;font-weight:900;font-size:15px;min-height:44px;';
      btn.addEventListener('click', () => { close(); opts.onAction(); });
      t.appendChild(btn);
    }
    box.appendChild(t);
    const duration = opts.duration === undefined ? (opts.actionLabel ? 6000 : 3000) : opts.duration;
    if (duration > 0) setTimeout(close, duration);
    return { close: close };
  }

  // 二重送信防止・オフライン再送の照合に使う一意ID
  function newClientId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  function currentStaff() {
    try { return JSON.parse(localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO) || 'null'); } catch (e) { return null; }
  }

  // ---------------------------------------------------------------------------
  // 4b. テスト環境バッジ
  // ---------------------------------------------------------------------------
  if (KawabataConfig.ENV === 'test') {
    document.addEventListener('DOMContentLoaded', function () {
      const b = document.createElement('div');
      b.id = 'kawabata-test-env-badge';
      b.textContent = 'テスト環境';
      b.style.cssText = 'position:fixed;top:4px;right:4px;z-index:2147483647;background:#d9534f;color:#fff;font-size:11px;font-weight:bold;padding:2px 8px;border-radius:10px;opacity:.85;pointer-events:none;';
      document.body.appendChild(b);
    });
  }

  // ---------------------------------------------------------------------------
  // 5. グローバル公開
  // ---------------------------------------------------------------------------
  window.Kawabata = {
    Config: KawabataConfig,
    config: KawabataConfig,
    escapeHtml: escapeHtml,
    isDebugMode: isDebugMode,
    debugLog: debugLog,
    apiCall: apiCall,
    fetchProducts: function (options) {
      return apiCall('fetchProducts', {}, Object.assign({ auth: 'customer' }, options));
    },
    submitOrder: function (payload, options) {
      return apiCall('order', payload, Object.assign({ auth: 'customer' }, options));
    },
    getMyProfile: function (options) {
      return apiCall('getMyProfile', {}, Object.assign({ auth: 'customer' }, options));
    },
    submitSpecimenRequest: function (payload, options) {
      return apiCall('request', payload, Object.assign({ auth: 'customer' }, options));
    },
    registerCustomer: function (payload, options) {
      return apiCall('apply', payload, Object.assign({ auth: 'customer' }, options));
    },
    initStaffAuth: initStaffAuth,
    showStaffLoginModal: showStaffLoginModal,
    showToast: showToast,
    newClientId: newClientId,
    currentStaff: currentStaff,
    issueSharedDeviceCode: issueSharedDeviceCode,
    staffLogout: staffLogout
  };

})(window);
