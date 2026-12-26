/**
 * =============================================================================
 * 川畑水産 システム共通ライブラリ (assets/common.js)
 * @version 2.9.2
 * @lastModified 2026-12-26 21:00:00 JST
 * @modifiedBy Claude
 * @note v2.9.2: 赤いお知らせ(ボタンなし)は約6秒で消える・入力中の欄やボタンと [data-toast-avoid] に重ねない、ログイン画面の文から「セッション」を外す。 旧 v2.9.1: 版の番号だけ(2.9.1)。動きは 2.9.0 と同じ。
 * @note v2.9.0: 「あとでログイン」後は読み込み中の表示を止め、本文に「ログインすると一覧が出ます」と［ログイン］を残す / 自分でログアウトしたときは洋上の依頼一覧の保存も消す(期限切れでは消さない) / 同じ文のお知らせは1枚にまとめる / ログイン画面の文言。 v2.8.1: 上部の帯(ログインが必要です 等)は画面の一番上に押し下げて表示し、ヘッダーのボタンを隠さない・すべて✕で閉じられる / 顧客の認証切れ案内の「閉じる」ボタンをやめた(LINEの画面を閉じない。トーストは✕でトーストだけ閉じる)・文言からカートを外した / silentAuth の呼び出し側が案内を出せる / 業務キャッシュの消去対象から「送信中の注文」を外した。 v2.8.0: トーストは出しっぱなしでも✕で閉じられる・表示位置を上げられる(bottomOffset / body[data-toast-offset])・role付与 / 認証切れ: LINE内では liff.login を呼ばず「閉じて開き直し」案内(liff.logout は先に呼ばない) / BUSY は自動で最大2回再試行(noRetry で無効) / 認証失敗・ログアウトで業務キャッシュを消去(洋上の未送信キューは残す) / スタッフログインに「あとでログイン」(上部の細い帯に縮む)・LINEログイン後の自動続行 / verifySession の expiresAt を保存し残り3日未満で再ログイン案内。 v2.3.0: サーバーとの食い違いを解消(verifySession/staffLogout, user/staff, code/deviceCode)、エラーコード3種(AUTH_REQUIRED/SESSION_EXPIRED/FORBIDDEN)での誘導、保存済みセッションは即時に画面を開き裏で確認(圏外・低速でも待たない)、取り消しトースト showToast、二重送信防止ID newClientId、端末コード表示モーダル。 v2.2.0: 本番/テスト環境の自動切替(hostname判定)・テスト環境バッジ・LIFF未設定時のガード。 v2.1.0: セキュリティ刷新: LINE IDトークン検証 / スタッフセッショントークン / デフォルト拒否API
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
    VERSION: '2.9.2',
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
      STAFF_EXPIRES_AT: 'kawabata_staff_expires_at',
      STAFF_EXPIRY_WARNED: 'kawabata_staff_expiry_warned',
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

    // 認証トークンの付与(顧客のIDトークンは通信のたびに once() で付ける)
    if (authType === 'staff') {
      requestBody.sessionToken = localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN) || "";
    }

    debugLog(`[apiCall] action=${action}, authType=${authType}`);

    // 1回分の通信(トークンは毎回付け直す)
    async function once() {
      const body = Object.assign({}, requestBody);
      if (authType === 'customer') {
        let t = null;
        if (typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
          try { t = liff.getIDToken(); } catch (e) { debugLog('Failed to get ID token:', e); }
        }
        body.idToken = t || "";
      }
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(KawabataConfig.GAS_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // CORSプリフライト回避
          body: JSON.stringify(body),
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error(`HTTPエラー ${res.status}`);
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch (parseErr) {
          throw new Error("サーバーからの応答を解析できませんでした。");
        }
      } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === 'AbortError') {
          throw new Error("通信がタイムアウトしました。電波の良い場所でお試しください。");
        }
        throw err;
      }
    }

    let data = await once();

    // BUSY(ロック待ち切れ): 1秒後・3秒後に自動で再試行してから失敗にする
    if (!options.noRetry && action !== 'createProduct' && action !== 'uploadImage') { // 写真つきの登録は再試行すると二重登録になりうる
      const delays = [1000, 3000];
      for (let i = 0; i < delays.length && data && data.status === 'error' && data.code === 'BUSY'; i++) {
        debugLog(`[apiCall] BUSY -> retry ${i + 1}`);
        await new Promise(r => setTimeout(r, delays[i]));
        data = await once();
      }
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
  }

  // 端末に残した業務キャッシュを消す(認証失敗・ログアウト時)。
  // 残すもの: 顧客側の一覧・カート・受取不可日・選択中タブ、洋上の未送信キュー、表示設定
  const KEEP_KEYS = [
    'kawabata_catalog_cache_v1', 'kawabata_cart_cache_v1', 'kawabata_ng_dates_v1', 'kawabata_active_tab',
    'kawabata_cart_names_v1', 'kawabata_order_notes_v1', 'kawabata_client_order_id_v1', 'kawabata_pending_order_v1',
    'kawabata_collect_sync_queue_v1', 'kawabata_boat_sync_queue_v3',
    'kawabata_boat_sunlight_mode', 'kawabata_boat_show_completed', 'kawabata_boat_datasource_mode_v3',
    'kawabata_notice_failed_v1', 'kawabata_picking_checks_v2', 'kawabata_summary_checks_v2',
    'kawabata_boat_requests_data_v3', 'kawabata_boat_rejected_v1',
    'kawabata_phone', 'kawabata_cust_name', 'kawabata_request_draft_auth_v1'
  ];
  // 認証切れでは残し、ログアウトのときだけ消すもの
  const LOGOUT_ONLY_KEYS = ['kawabata_boat_requests_data_v3', 'kawabata_boat_rejected_v1', 'kawabata_boat_last_sync_time'];
  function clearBusinessCaches() {
    try {
      const names = [];
      for (let i = 0; i < localStorage.length; i++) names.push(localStorage.key(i));
      names.forEach(k => {
        if (k && k.indexOf('kawabata_') === 0 && KEEP_KEYS.indexOf(k) < 0) {
          try { localStorage.removeItem(k); } catch (e) {}
        }
      });
    } catch (e) {}
  }

  // 認証失敗時のハンドリング
  let customerAuthToast = null;
  function handleAuthFailure(authType, errorResponse) {
    debugLog('[handleAuthFailure]', authType, errorResponse);
    if (authType === 'customer') {
      // 同じ画面で何度も出さない(出しっぱなしの案内が残っている間は追加しない)
      if (customerAuthToast) return;
      const inClient = (typeof liff !== 'undefined' && typeof liff.isInClient === 'function') ? (function () { try { return liff.isInClient(); } catch (e) { return false; } })() : false;
      const onClose = () => { customerAuthToast = null; };
      if (inClient) {
        // LINEアプリ内では liff.login が効かないので、閉じて開き直してもらう。
        // 「閉じる」ボタンは置かない(お知らせの✕でお知らせだけ閉じる。LINEの画面は閉じない)
        customerAuthToast = showToast('LINEの認証が切れました。LINEの画面をいったん閉じて、もう一度開いてください', {
          type: 'error', duration: 0, onClose: onClose
        });
      } else if (!KawabataConfig.LIFF_ID_CUSTOMER) {
        alert("テスト用LIFF未設定のためLINEログインできません");
      } else if (typeof liff !== 'undefined' && liff.login) {
        customerAuthToast = showToast("LINEの認証の有効期限が切れました。", {
          type: 'error', duration: 0, actionLabel: 'LINEで再ログイン', onClose: onClose,
          onAction: function () { liff.login({ redirectUri: window.location.href }); }
        });
      }
    } else if (authType === 'staff') {
      // 社内画面: セッショントークンを破棄してログイン案内を表示
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRES_AT);
      showStaffLoginModal("ログインの期限が切れました。もう一度ログインしてください。", { fromFailure: true });
      clearBusinessCaches(); // 消すのはスタッフのセッション失効のときだけ（顧客のLINE認証切れでは端末の保存を消さない）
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

  // 画面上部の細い帯(消えない案内。必要なら✕で閉じられる)
  function showBand(id, message, opts = {}) {
    if (!document.body) return null;
    // 帯は画面の一番上に「押し下げて」置く(fixedで重ねない)。ヘッダーのボタンを隠さない
    let box = document.getElementById('kawabata-band-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kawabata-band-box';
      box.style.cssText = 'position:relative;z-index:99998;display:flex;flex-direction:column;width:100%;';
      document.body.insertBefore(box, document.body.firstChild);
    }
    const old = document.getElementById(id);
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = id;
    el.setAttribute('role', 'status');
    el.style.cssText = 'background:#92400e;color:#fff;font-size:14px;font-weight:bold;padding:2px 4px 2px 10px;display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;font-family:-apple-system,sans-serif;line-height:1.3;box-sizing:border-box;';
    const msg = document.createElement('span');
    msg.textContent = message;
    msg.style.cssText = 'flex:0 1 auto;min-width:0;overflow-wrap:anywhere;';
    el.appendChild(msg);
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = opts.actionLabel;
      b.style.cssText = 'background:#fff;color:#92400e;border:none;border-radius:6px;padding:6px 12px;font-weight:900;font-size:14px;min-height:44px;white-space:nowrap;flex:none;';
      b.addEventListener('click', opts.onAction);
      el.appendChild(b);
    }
    if (opts.closable !== false) { // 帯は必ず✕で閉じられる
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '✕';
      x.setAttribute('aria-label', '閉じる');
      x.style.cssText = 'background:transparent;color:#fff;border:none;font-size:18px;min-width:44px;min-height:44px;flex:none;';
      x.addEventListener('click', () => el.remove());
      el.appendChild(x);
    }
    box.appendChild(el);
    return el;
  }
  function removeBand(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
  }

  // スタッフログインの状態
  let staffLoginDeferred = false;   // 「あとでログイン」を押した
  let staffLoginBusy = false;       // ログイン処理中(二度押し防止)
  const LOGIN_PENDING_KEY = 'kawabata_staff_login_pending';

  function hasStaffSession() {
    return !!localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
  }

  // 期限(epoch ms / epoch 秒 / 日時文字列)を ms にそろえる
  function parseExpiresAt(v) {
    if (v === null || v === undefined || v === '') return NaN;
    if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) {
      const n = Number(v);
      return n < 1e12 ? n * 1000 : n;
    }
    const t = Date.parse(String(v));
    return isNaN(t) ? NaN : t;
  }

  // 期限まで3日を切ったら、港にいるうちの再ログインをお願いする(同じ期限では一度だけ)
  function checkSessionExpiry() {
    try {
      const exp = Number(localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRES_AT));
      if (!isFinite(exp) || exp <= 0) return;
      const left = exp - Date.now();
      if (left <= 0 || left >= 3 * 24 * 3600 * 1000) return;
      if (localStorage.getItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRY_WARNED) === String(exp)) return;
      localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRY_WARNED, String(exp));
      showBand('kawabata-expiry-band', '港にいるうちに再ログインしてください（あと' + Math.max(1, Math.ceil(left / 86400000)) + '日で期限）', {
        actionLabel: 'ログイン', closable: true,
        onAction: () => { removeBand('kawabata-expiry-band'); showStaffLoginModal(''); }
      });
    } catch (e) {}
  }
  function saveExpiresAt(res) {
    const t = parseExpiresAt(res && res.expiresAt);
    if (isFinite(t)) localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRES_AT, String(t));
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
        checkSessionExpiry();
        if (navigator.onLine) {
          apiCall('verifySession', {}, { auth: 'staff' })
            .then(res => {
              if (res && res.status === 'success') {
                if (res.user) localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO, JSON.stringify(res.user));
                saveExpiresAt(res);
                checkSessionExpiry();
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

    // LINEログインから戻ってきた(直前にこの画面でログインを押した)場合は、ボタンを押させず続きへ進む
    try {
      const pending = Number(localStorage.getItem(LOGIN_PENDING_KEY));
      if (pending) {
        localStorage.removeItem(LOGIN_PENDING_KEY);
        if (Date.now() - pending < 10 * 60 * 1000 && typeof liff !== 'undefined' && liff.isLoggedIn && liff.isLoggedIn()) {
          execStaffLineLogin();
        }
      }
    } catch (e) {}
  }

  // スタッフ用ログインモーダルのDOM生成と表示
  // opts.fromFailure: 通信中に認証切れが分かった場合。「あとで」にしていれば、全画面では出さず帯だけにする
  function showStaffLoginModal(errorMessage = "", opts = {}) {
    if (opts.fromFailure && staffLoginDeferred) {
      showStaffLoginBand();
      return;
    }
    removeBand('kawabata-login-band');
    let modal = document.getElementById('kawabata-staff-auth-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'kawabata-staff-auth-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.innerHTML = `
        <style>
          #kawabata-staff-auth-modal {
            position: fixed; top: 0; left: 0; right: 0; bottom: 0;
            background: rgba(15, 23, 42, 0.85); backdrop-filter: blur(4px);
            display: flex; align-items: center; justify-content: center;
            z-index: 99999; padding: 16px; font-family: -apple-system, sans-serif;
            overflow-y: auto;
          }
          .kawabata-auth-card {
            background: #ffffff; width: 100%; max-width: 400px; max-height: 100%; overflow-y: auto;
            border-radius: 14px; padding: 24px 20px; box-shadow: 0 10px 25px rgba(0,0,0,0.25);
            text-align: center;
          }
          .kawabata-auth-title { font-size: 1.15rem; font-weight: bold; color: #005bac; margin-bottom: 4px; }
          .kawabata-auth-sub { font-size: 0.85rem; color: #555; margin-bottom: 18px; }
          .kawabata-auth-err { background: #fee2e2; border: 1px solid #fca5a5; color: #b91c1c; font-size: 0.85rem; padding: 8px 10px; border-radius: 6px; margin-bottom: 14px; text-align: left; }
          .kawabata-auth-btn-line {
            width: 100%; background: #15803d; color: #fff; border: none; border-radius: 8px;
            padding: 13px; font-size: 0.95rem; font-weight: bold; cursor: pointer; display: flex;
            align-items: center; justify-content: center; gap: 8px; margin-bottom: 16px; min-height: 44px;
          }
          .kawabata-auth-btn-line:disabled, .kawabata-auth-btn-code:disabled { opacity: .6; }
          .kawabata-auth-divider { display: flex; align-items: center; color: #555; font-size: 0.8rem; margin-bottom: 16px; }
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
            padding: 11px; font-size: 0.88rem; font-weight: bold; cursor: pointer; min-height: 44px;
          }
          .kawabata-auth-btn-later {
            width: 100%; background: #fff; color: #334155; border: 1.5px solid #94a3b8; border-radius: 8px;
            padding: 11px; font-size: 0.9rem; font-weight: bold; cursor: pointer; margin-top: 14px; min-height: 44px;
          }
        </style>
        <div class="kawabata-auth-card">
          <div style="font-size: 2.2rem; margin-bottom: 4px;">🔐</div>
          <div class="kawabata-auth-title">川畑水産 社内認証</div>
          <div class="kawabata-auth-sub">スタッフのログイン</div>

          <div id="kawabata-auth-error-box" class="kawabata-auth-err" role="alert" style="${errorMessage ? '' : 'display:none;'}">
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
            <input type="text" id="kawabata-shared-code" class="kawabata-code-input" placeholder="6桁コード" maxlength="6" inputmode="numeric" style="font-size:16px;">
            <button type="button" class="kawabata-auth-btn-code" id="btn-staff-code-login">
              端末登録コードで認証 (出荷専用)
            </button>
          </div>
          <div style="font-size: 0.8rem; color: #555; margin-top: 12px; line-height: 1.4;">
            ※作業場共有タブレット等は、管理者が発行した6桁コードでログインできます（10分有効）。
          </div>
          <button type="button" class="kawabata-auth-btn-later" id="btn-staff-login-later">あとでログイン</button>
        </div>
      `;
      document.body.appendChild(modal);

      // イベントリスナー設定
      document.getElementById('btn-staff-line-login').addEventListener('click', execStaffLineLogin);
      document.getElementById('btn-staff-code-login').addEventListener('click', execSharedCodeLogin);
      document.getElementById('btn-staff-login-later').addEventListener('click', deferStaffLogin);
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

  // 「あとでログイン」: 全画面をやめて、上部の細い帯に縮める
  function deferStaffLogin() {
    const modal = document.getElementById('kawabata-staff-auth-modal');
    if (modal) modal.style.display = 'none';
    if (!hasStaffSession()) {
      staffLoginDeferred = true;
      showStaffLoginBand();
    }
  }
  // 本文に残す「ログインが必要」の案内。帯を閉じても消えない。読み込み中の表示は隠す
  function showStaffLoginCard() {
    if (!document.body || hasStaffSession()) return;
    document.body.classList.add('kawabata-login-required');
    if (!document.getElementById('kawabata-login-card-style')) {
      const st = document.createElement('style');
      st.id = 'kawabata-login-card-style';
      st.textContent = 'body.kawabata-login-required .empty-state, body.kawabata-login-required .state-box, body.kawabata-login-required [data-state="loading"] { display: none !important; }';
      document.head.appendChild(st);
    }
    if (document.getElementById('kawabata-login-card')) return;
    const card = document.createElement('div');
    card.id = 'kawabata-login-card';
    card.style.cssText = 'margin:16px 12px;padding:20px 14px;background:#fff;color:#1e293b;border:2px solid #92400e;border-radius:12px;text-align:center;font-family:-apple-system,sans-serif;';
    const msg = document.createElement('div');
    msg.textContent = 'ログインすると一覧が出ます';
    msg.style.cssText = 'font-size:16px;font-weight:bold;margin-bottom:12px;';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'kawabata-login-card-btn';
    btn.textContent = 'ログイン';
    btn.style.cssText = 'background:#005bac;color:#fff;border:none;border-radius:8px;min-height:48px;padding:0 32px;font-size:16px;font-weight:bold;';
    btn.addEventListener('click', () => { staffLoginDeferred = false; showStaffLoginModal(''); });
    card.appendChild(msg);
    card.appendChild(btn);
    // 画面上部の見出し・タブの直後に置く
    const tops = Array.prototype.filter.call(document.body.children, el => el.matches('header, .tabs-bar, .sticky-top-bar'));
    if (tops.length) {
      tops[tops.length - 1].insertAdjacentElement('afterend', card);
    } else {
      document.body.insertBefore(card, document.body.firstChild);
    }
  }
  function removeStaffLoginCard() {
    if (document.body) document.body.classList.remove('kawabata-login-required');
    const c = document.getElementById('kawabata-login-card');
    if (c) c.remove();
  }
  function showStaffLoginBand() {
    showStaffLoginCard();
    showBand('kawabata-login-band', 'ログインが必要です', {
      actionLabel: 'ログイン', closable: true,
      onAction: () => { staffLoginDeferred = false; showStaffLoginModal(''); }
    });
  }

  function showAuthError(msg) {
    const errBox = document.getElementById('kawabata-auth-error-box');
    if (errBox) {
      errBox.innerText = msg;
      errBox.style.display = 'block';
    } else {
      alert(msg);
    }
  }
  function setLoginBusy(on) {
    staffLoginBusy = on;
    ['btn-staff-line-login', 'btn-staff-code-login'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.disabled = on;
    });
  }

  // ログイン成功時の共通処理(トークン保存・画面を閉じる・呼び出し元へ通知)
  function staffLoginSucceeded(res) {
    localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN, res.sessionToken);
    const loginUser = res.user || res.staff || { name: 'スタッフ', role: '' };
    localStorage.setItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO, JSON.stringify(loginUser));
    saveExpiresAt(res);
    staffLoginDeferred = false;
    try { localStorage.removeItem(LOGIN_PENDING_KEY); } catch (e) {}
    const modal = document.getElementById('kawabata-staff-auth-modal');
    if (modal) modal.style.display = 'none';
    removeBand('kawabata-login-band');
    removeBand('kawabata-expiry-band');
    removeStaffLoginCard();
    if (typeof staffAuthCallback === 'function') staffAuthCallback(loginUser);
  }

  // スタッフLINEログイン実行
  async function execStaffLineLogin() {
    if (staffLoginBusy) return; // 二度押し防止
    if (!KawabataConfig.LIFF_ID_STAFF) {
      showAuthError("テスト用LIFF未設定のためLINEログインできません");
      return;
    }
    if (typeof liff === 'undefined') {
      showAuthError("LINE SDKの読み込みに失敗しました。ページを再読み込みしてください。");
      return;
    }
    let navigating = false;
    setLoginBusy(true);
    try {
      await ensureLiff(KawabataConfig.LIFF_ID_STAFF);
      const idToken = liff.isLoggedIn() ? liff.getIDToken() : null;
      if (!idToken) {
        // ログイン画面へ移動。戻ってきたら自動で続きへ進めるよう印を残す
        try { localStorage.setItem(LOGIN_PENDING_KEY, String(Date.now())); } catch (e) {}
        navigating = true;
        liff.login({ redirectUri: window.location.href });
        return; // 画面が移動するので、ボタンは押せないままにしておく
      }

      // GASへスタッフログインリクエスト
      const res = await apiCall('staffLogin', { idToken: idToken }, { auth: 'public' });
      if (res.status === 'success' && res.sessionToken) {
        staffLoginSucceeded(res);
      } else {
        showAuthError(res.message || "スタッフマスタに登録されていないか、無効化されています。");
      }
    } catch (e) {
      showAuthError("ログイン処理中にエラーが発生しました。電波の良い場所でもう一度お試しください。");
      debugLog('execStaffLineLogin error', e);
    } finally {
      if (!navigating) setLoginBusy(false);
    }
  }

  // 共有端末コードログイン実行
  async function execSharedCodeLogin() {
    if (staffLoginBusy) return;
    const codeInput = document.getElementById('kawabata-shared-code');
    const code = codeInput ? codeInput.value.trim() : '';
    if (!code || code.length !== 6) {
      showAuthError("6桁の登録コードを入力してください。");
      return;
    }
    setLoginBusy(true);
    try {
      const res = await apiCall('registerSharedDevice', { deviceCode: code }, { auth: 'public' });
      if (res.status === 'success' && res.sessionToken) {
        staffLoginSucceeded(res);
      } else {
        showAuthError(res.message || "コードが無効か、有効期限が切れています。");
      }
    } catch (e) {
      showAuthError("コード認証中にエラーが発生しました。電波の良い場所でもう一度お試しください。");
      debugLog('execSharedCodeLogin error', e);
    } finally {
      setLoginBusy(false);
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
        try { await apiCall('staffLogout', {}, { auth: 'staff', silentAuth: true, timeout: 8000, noRetry: true }); } catch (e) {}
      }
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_SESSION_TOKEN);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_USER_INFO);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRES_AT);
      localStorage.removeItem(KawabataConfig.STORAGE_KEYS.STAFF_EXPIRY_WARNED);
      try { localStorage.removeItem(LOGIN_PENDING_KEY); } catch (e) {}
      clearBusinessCaches(); // 洋上の未送信キューは残る
      // 自分でログアウトしたときだけ、洋上の依頼一覧(店名などを含む)も消す
      LOGOUT_ONLY_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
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
   * @param {object} opts { type: 'info'|'success'|'error', duration: ms(0で出しっぱなし。必ず✕で閉じられる),
   *                        actionLabel, onAction, onClose, bottomOffset: 下からの距離px(既定 body[data-toast-offset] か 16) }
   */
  function showToast(message, opts = {}) {
    let box = document.getElementById('kawabata-toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kawabata-toast-box';
      box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:2147483646;display:flex;flex-direction:column;gap:8px;width:min(94vw,440px);pointer-events:none;';
      document.body.appendChild(box);
    }
    // 表示位置: オプション > ページの data-toast-offset > 16px(固定フッターがある画面は後者で上げる)
    let off = Number(opts.bottomOffset);
    if (opts.bottomOffset === undefined || !isFinite(off)) {
      off = Number(document.body && document.body.dataset ? document.body.dataset.toastOffset : NaN);
      if (!isFinite(off)) off = 16;
    }
    box.style.bottom = `calc(${off}px + env(safe-area-inset-bottom, 0px))`;
    box.dataset.baseBottom = box.style.bottom;

    const colors = { info: '#1e293b', success: '#15803d', error: '#b91c1c' };
    const t = document.createElement('div');
    t.setAttribute('role', opts.type === 'error' ? 'alert' : 'status');
    t.style.cssText = `pointer-events:auto;background:${colors[opts.type] || colors.info};color:#fff;border-radius:12px;padding:12px 14px;font-size:15px;font-weight:bold;display:flex;align-items:center;gap:10px;box-shadow:0 6px 20px rgba(0,0,0,.3);`;
    const msg = document.createElement('div');
    msg.style.cssText = 'flex:1;line-height:1.4;';
    msg.textContent = message;
    t.appendChild(msg);
    // 同じ文のお知らせは重ねず、新しい1枚にする(ボタン付きは別々の操作なので残す)
    if (!opts.actionLabel) {
      const key = (opts.type || 'info') + '\n' + message;
      Array.prototype.slice.call(box.children).forEach(el => { if (el.getAttribute('data-toast-key') === key) el.remove(); });
      t.setAttribute('data-toast-key', key);
    }
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      t.remove();
      if (typeof opts.onClose === 'function') { try { opts.onClose(); } catch (e) {} }
    };
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = opts.actionLabel;
      btn.style.cssText = 'background:#fff;color:#0f172a;border:none;border-radius:8px;padding:10px 14px;font-weight:900;font-size:15px;min-height:44px;';
      btn.addEventListener('click', () => { close(); opts.onAction(); });
      t.appendChild(btn);
    }
    let duration = opts.duration === undefined ? (opts.actionLabel ? 6000 : 3000) : opts.duration;
    // 赤いお知らせ(ボタンなし)は出しっぱなしにせず、約6秒で消す(✕でもすぐ閉じられる)。欄やボタンをふさいだままにしない
    const redNoAction = opts.type === 'error' && !opts.actionLabel;
    if (redNoAction && !(duration > 0 && duration <= TOAST_ERROR_MS)) duration = TOAST_ERROR_MS;
    if (!(duration > 0) || redNoAction) {
      // 出しっぱなしのお知らせは、必ず✕で閉じられる
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '✕';
      x.setAttribute('aria-label', '閉じる');
      x.style.cssText = 'background:transparent;color:#fff;border:none;font-size:20px;min-width:44px;min-height:44px;flex:none;';
      x.addEventListener('click', close);
      t.appendChild(x);
    }
    box.appendChild(t);
    placeToastBox();
    if (duration > 0) setTimeout(close, duration);
    return { close: close };
  }

  const TOAST_ERROR_MS = 6000;
  // お知らせの置き場所: 入力中の欄・押そうとしているボタン(フォーカスのあるもの)と、[data-toast-avoid](編集画面の題名と✕など)に重ねない。
  // 重なるときは上か下の、重ならない方へ移す(どちらも重なるなら重なりの少ない方)
  function toastAvoidRects() {
    const out = [];
    const a = document.activeElement;
    if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(a.tagName)) out.push(a.getBoundingClientRect());
    document.querySelectorAll('[data-toast-avoid]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && el.offsetParent !== null) out.push(r);
    });
    return out;
  }
  function overlapArea(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return (w > 0 && h > 0) ? w * h : 0;
  }
  function placeToastBox() {
    const box = document.getElementById('kawabata-toast-box');
    if (!box || !box.children.length) return;
    const base = box.dataset.baseBottom || '';
    const toBottom = () => { box.style.removeProperty('top'); box.style.removeProperty('bottom'); if (base) box.style.bottom = base; box.dataset.place = 'bottom'; };
    toBottom();   // まず画面ごとの既定の位置(下)
    const avoid = toastAvoidRects();
    if (!avoid.length) return;
    const score = () => { const r = box.getBoundingClientRect(); return avoid.reduce((n, a) => n + overlapArea(r, a), 0); };
    const sBottom = score();
    if (!sBottom) return;
    box.style.setProperty('top', 'calc(8px + env(safe-area-inset-top, 0px))', 'important');
    box.style.setProperty('bottom', 'auto', 'important');
    box.dataset.place = 'top';
    if (score() < sBottom) return;
    toBottom();
  }
  document.addEventListener('focusin', () => setTimeout(placeToastBox, 0));
  document.addEventListener('focusout', () => setTimeout(placeToastBox, 0));
  window.addEventListener('resize', () => placeToastBox());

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
      b.style.cssText = 'position:fixed;top:4px;right:4px;z-index:2147483647;background:#d9534f;color:#fff;font-size:12px;font-weight:bold;padding:2px 8px;border-radius:10px;opacity:.85;pointer-events:none;';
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
    showBand: showBand,
    removeBand: removeBand,
    handleAuthFailure: handleAuthFailure,
    clearBusinessCaches: clearBusinessCaches,
    newClientId: newClientId,
    currentStaff: currentStaff,
    issueSharedDeviceCode: issueSharedDeviceCode,
    staffLogout: staffLogout
  };

})(window);
