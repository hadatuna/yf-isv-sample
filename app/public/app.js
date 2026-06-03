'use strict';

/**
 * フロント側ロジック
 *  - /api/config から「ブラウザから見た Yellowfin URL」を取得
 *  - その URL から JS API v3 スクリプト(/JsAPI/v3)を動的に読み込み yellowfin.init()
 *  - 各タブで SSO トークンを使ってダッシュボード/レポートを埋め込み、
 *    ストーリー/シグナルは REST(プロキシ) 経由で描画する
 */

// ===========================================================================
// 設定の集約ポイント（Yellowfin バージョン差はまずここを調整）
//   JS API v3 のロード関数に SSO ログイントークンをどう渡すか、引数名は何か、を集約。
// ===========================================================================
const JSAPI = {
  scriptPath: '/JsAPI/v3',
  // ダッシュボード/レポートを指す ID の引数名（JS API v3）
  dashboardIdKey: 'dashboardUUID',
  reportIdKey: 'reportUUID',
};

let config = null;
let currentUser = null; // ログイン中のホストアプリユーザー
let ssoToken = null; // SSO タブで取得・表示するトークン
let sessionEstablished = false; // JS API セッションを newSession で確立済みか
let jsApiReady = false;

// --- 小物 ------------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const el = (sel) => document.querySelector(sel);

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function setSsoStatus(state, text) {
  const badge = $('#sso-status');
  badge.className = 'badge ' + (state === 'ok' ? 'badge-ok' : state === 'err' ? 'badge-err' : 'badge-wait');
  badge.textContent = 'SSO: ' + text;
}

// --- 初期化 ----------------------------------------------------------------
async function boot() {
  setupTabs();
  config = await api('/api/config');
  wireLogin();
  wireButtons();

  // 既存セッションがあればそのままアプリ表示、無ければログイン画面
  try {
    currentUser = await api('/api/me');
    await enterApp();
  } catch {
    showLogin();
  }
}

function showLogin() {
  resetEmbeds(); // 前のユーザーの表示内容が残らないようにする
  $('#login-screen').hidden = false;
  $('#app-body').hidden = true;
  $('#user-area').hidden = true;
  setSsoStatus('wait', '未ログイン');
}

// 埋め込み済みのコンテンツ・選択状態・SSO 出力をすべて初期化し、タブを①に戻す
function resetEmbeds() {
  ['#dashboard-container', '#report-container', '#story-container', '#signal-container'].forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) { el.innerHTML = ''; el.style.height = ''; } // 自動調整した高さも戻す
  });
  const out = $('#sso-out');
  if (out) out.textContent = '（ここに結果が表示されます）';
  // ドロップダウンも読み込み中表示に戻す（ログイン後に再取得される）
  ['#dashboard-select', '#report-select', '#story-select'].forEach((sel) => {
    const el = document.querySelector(sel);
    if (el) el.innerHTML = '<option value="">読み込み中...</option>';
  });
  // タブを ① SSO に戻す
  document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  const tab = document.querySelector('.tab[data-tab="sso"]');
  const panel = $('#panel-sso');
  if (tab) tab.classList.add('active');
  if (panel) panel.classList.add('active');
}

// ログイン成功後に呼ぶ：本体表示・JS API初期化・一覧ロード
async function enterApp() {
  $('#login-screen').hidden = true;
  $('#app-body').hidden = false;
  $('#user-area').hidden = false;
  $('#user-name').textContent = currentUser.displayName + ' → YF: ' + currentUser.yfUser;
  setSsoStatus('wait', 'ログイン済み（トークン未取得）');

  // JS API v3 スクリプトを Yellowfin サーバから読み込む（初回のみ）
  if (!jsApiReady) {
    try {
      await loadScript(config.yfPublicUrl + JSAPI.scriptPath);
      if (typeof window.yellowfin !== 'undefined') {
        await window.yellowfin.init();
        jsApiReady = true;
        console.log('Yellowfin JS API v3 initialized');
      } else {
        console.error('yellowfin オブジェクトが見つかりません。JS API v3 の読み込みに失敗しました。');
      }
    } catch (e) {
      console.error('JS API ロード失敗:', e.message);
    }
  }

  // 一覧をプリロード（失敗してもタブは使える）
  loadDashboardList();
  loadReportList();
  loadStoryList();
}

function wireLogin() {
  $('#login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const errBox = $('#login-error');
    errBox.textContent = '';
    try {
      currentUser = await api('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: $('#login-username').value,
          password: $('#login-password').value,
        }),
      });
      ssoToken = null; // ユーザーが変わったので取り直す
      sessionEstablished = false;
      await enterApp();
    } catch (e) {
      errBox.textContent = e.message;
    }
  });

  $('#btn-logout').addEventListener('click', async () => {
    // 1) ブラウザの Yellowfin JS API セッションを終了
    if (sessionEstablished && window.yellowfin && typeof window.yellowfin.logoff === 'function') {
      await new Promise((resolve) => {
        let done = false;
        const fin = () => { if (!done) { done = true; resolve(); } };
        try { window.yellowfin.logoff(fin); } catch { fin(); }
        setTimeout(fin, 3000); // 応答が無くても先へ進む
      });
    }
    // 2) サーバ側でログイントークンを失効 + アプリセッション破棄
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    currentUser = null;
    ssoToken = null;
    sessionEstablished = false;
    showLogin();
  });
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('script load failed: ' + src));
    document.head.appendChild(s);
  });
}

// --- タブ切替 --------------------------------------------------------------
function setupTabs() {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $('#panel-' + btn.dataset.tab).classList.add('active');
    });
  });
}

// --- JS API セッション確立（必要時に1回） ---------------------------------
// サーバから SSO トークンを取得し、yellowfin.newSession(token) でセッションを張る。
// 以降の loadDashboard / loadReport はこのセッションで動くため token は渡さない。
async function ensureSession() {
  if (sessionEstablished) return;
  const data = await api('/api/sso/token', { method: 'POST' });
  const token = extractToken(data.token);
  await window.yellowfin.newSession(token);
  sessionEstablished = true;
  setSsoStatus('ok', '接続済み (' + (data.yfUser || 'user') + ')');
}

// REST レスポンスからトークン文字列を取り出す（構造差を吸収）
function extractToken(t) {
  if (typeof t === 'string') return t;
  return t?.securityToken || t?.token || t?.loginSessionId || JSON.stringify(t);
}

// --- ボタン配線 ------------------------------------------------------------
function wireButtons() {
  $('#btn-sso').addEventListener('click', async () => {
    const out = $('#sso-out');
    out.textContent = '取得中...';
    try {
      const data = await api('/api/sso/token', { method: 'POST' });
      ssoToken = extractToken(data.token);
      setSsoStatus('ok', '接続済み (' + (data.yfUser || 'user') + ')');
      out.textContent =
        'ログインユーザー: ' + currentUser.username + ' (' + currentUser.displayName + ')\n' +
        'マッピング先 YF ユーザー: ' + data.yfUser + '\n' +
        'tokenType: ' + data.tokenType + '\n' +
        'token: ' + ssoToken + '\n\n' +
        '※ このトークンはサーバが REST API で発行。あなたのパスワードも管理者資格情報も\n' +
        '   ブラウザ／Yellowfin には渡していません（マッピングしたユーザー名のみ使用）。';
    } catch (e) {
      setSsoStatus('err', '失敗');
      out.textContent = 'エラー: ' + e.message;
    }
  });

  $('#btn-dashboard').addEventListener('click', () => embedDashboard());
  $('#btn-report').addEventListener('click', () => embedReport());
  $('#btn-story').addEventListener('click', () => showStory());
  $('#btn-signal').addEventListener('click', () => showSignals());
}

// --- 一覧ロード（ドロップダウン） -----------------------------------------
async function fillSelect(selectSel, items, labelFn) {
  const sel = $(selectSel);
  sel.innerHTML = '';
  if (!items.length) {
    sel.innerHTML = '<option value="">（コンテンツがありません）</option>';
    return;
  }
  for (const it of items) {
    const opt = document.createElement('option');
    opt.value = it.id;
    opt.textContent = labelFn(it);
    sel.appendChild(opt);
  }
}

async function loadDashboardList() {
  try {
    const items = await api('/api/dashboards');
    fillSelect('#dashboard-select', items, (d) => d.name);
  } catch (e) {
    fillSelect('#dashboard-select', [], () => '');
    console.warn('dashboards:', e.message);
  }
}
async function loadReportList() {
  try {
    const items = await api('/api/reports');
    fillSelect('#report-select', items, (r) => r.name);
  } catch (e) {
    fillSelect('#report-select', [], () => '');
    console.warn('reports:', e.message);
  }
}
async function loadStoryList() {
  try {
    const items = await api('/api/stories');
    fillSelect('#story-select', items, (s) => s.name);
  } catch (e) {
    fillSelect('#story-select', [], () => '');
    console.warn('stories:', e.message);
  }
}

// コンテナ内の実コンテンツの最下端を測る（getBoundingClientRect はクロスブラウザで安定）。
function measureContentHeight(container) {
  const top = container.getBoundingClientRect().top;
  let maxBottom = 0;
  container.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0 || ['IMG', 'CANVAS', 'SVG'].includes(el.tagName)) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.width > 0) maxBottom = Math.max(maxBottom, r.bottom - top);
    }
  });
  return Math.ceil(maxBottom);
}

// 埋め込んだダッシュボードの自然な高さにコンテナを合わせる（内部スクロール/はみ出しを無くす）。
// 既定の小さい高さのまま描画させ、はみ出した分から自然なコンテンツ高さを得て、その高さに広げる。
// ※ overflow:visible の scrollHeight はブラウザ差がある（Firefox は overflow 分を含めない）ため、
//    計測中だけ overflow:hidden にして scrollHeight を正しく取得する。保険で葉要素の最下端も併用。
async function fitEmbedHeight(container) {
  const prevOverflow = container.style.overflow;
  container.style.overflow = 'hidden';
  let h = 0;
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 600));
    h = Math.max(h, container.scrollHeight, measureContentHeight(container));
  }
  if (h) {
    container.style.height = (h + 8) + 'px';
    // 広げた後に再フローしてまだはみ出る場合は1度だけ補正
    await new Promise((r) => setTimeout(r, 500));
    const need = Math.max(container.scrollHeight, measureContentHeight(container));
    if (need > container.clientHeight + 8) container.style.height = (need + 8) + 'px';
  }
  container.style.overflow = prevOverflow;
}

// --- ② ダッシュボード埋め込み (JS API v3) ---------------------------------
async function embedDashboard() {
  const id = $('#dashboard-select').value;
  const container = $('#dashboard-container');
  if (!id) { container.textContent = 'ダッシュボードを選択してください'; return; }
  container.innerHTML = '<div class="loading">読み込み中...</div>';
  try {
    await ensureSession();
    container.innerHTML = '';
    container.style.height = ''; // 既定(min-height)で描画 → scrollHeight で自然高さを得る
    const opts = { element: container };
    opts[JSAPI.dashboardIdKey] = id;
    await window.yellowfin.loadDashboard(opts);
    await fitEmbedHeight(container);
  } catch (e) {
    container.style.height = '';
    container.innerHTML = '<div class="err-box">埋め込み失敗: ' + e.message + '</div>';
  }
}

// --- ③ レポート埋め込み (JS API v3) ---------------------------------------
// 単一レポート（チャート等）はコンテナ高さに合わせて伸縮するため、
// ダッシュボードのような自動フィットではなく、見やすい固定高さを与える。
const REPORT_HEIGHT = 600;
async function embedReport() {
  const id = $('#report-select').value;
  const container = $('#report-container');
  if (!id) { container.textContent = 'レポートを選択してください'; return; }
  container.innerHTML = '<div class="loading">読み込み中...</div>';
  try {
    await ensureSession();
    container.innerHTML = '';
    container.style.height = REPORT_HEIGHT + 'px';
    const opts = { element: container };
    opts[JSAPI.reportIdKey] = id;
    await window.yellowfin.loadReport(opts);
  } catch (e) {
    container.style.height = '';
    container.innerHTML = '<div class="err-box">埋め込み失敗: ' + e.message + '</div>';
  }
}

// --- ④ ストーリー埋め込み (REST) ------------------------------------------
// バックエンドが REST API でストーリー本文(HTML)を取得して返すので、それを iframe で表示する。
async function showStory() {
  const id = $('#story-select').value;
  const container = $('#story-container');
  if (!id) { container.textContent = 'ストーリーを選択してください'; return; }
  container.innerHTML = '<div class="loading">読み込み中...</div>';
  try {
    // 本文(StoryBody.i4)のレンダリングには Yellowfin のセッションが要るため、先に確立する。
    // localhost:3000 と :8080 は同一サイト扱いのため、確立したセッション Cookie は iframe にも流れる。
    await ensureSession();
  } catch (e) {
    container.innerHTML = '<div class="err-box">SSO セッション確立に失敗: ' + e.message + '</div>';
    return;
  }
  const iframe = document.createElement('iframe');
  iframe.className = 'story-frame';
  iframe.src = '/api/stories/' + encodeURIComponent(id) + '/body';
  container.innerHTML = '';
  container.appendChild(iframe);
}

// --- ⑤ シグナル埋め込み (REST) --------------------------------------------
async function showSignals() {
  const container = $('#signal-container');
  container.innerHTML = '<div class="loading">読み込み中...</div>';
  try {
    const items = await api('/api/signals');
    if (!items.length) {
      container.innerHTML = '<div class="info-box">シグナルがまだありません。' +
        'Yellowfin 側でシグナル分析ジョブを実行すると生成されます。</div>';
      return;
    }
    container.innerHTML = '';
    for (const s of items) {
      const card = document.createElement('div');
      card.className = 'signal-card';
      card.innerHTML =
        '<h4>' + escapeHtml(s.title) + '</h4>' +
        (s.date ? '<div class="signal-date">' + escapeHtml(String(s.date)) + '</div>' : '') +
        (s.value ? '<div class="signal-value">' + escapeHtml(s.value) + '</div>' : '');
      container.appendChild(card);
    }
  } catch (e) {
    container.innerHTML = '<div class="err-box">取得失敗: ' + e.message + '</div>';
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// 起動
boot().catch((e) => {
  console.error(e);
  setSsoStatus('err', '初期化失敗');
});
