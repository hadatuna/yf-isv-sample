'use strict';

/**
 * Yellowfin REST API クライアント
 * -----------------------------------------------------------------------------
 * このモジュールは「サーバ側だけ」で実行される。Yellowfin 管理者の資格情報や
 * アクセストークンをブラウザに渡さないことが、SSO 埋め込みのセキュリティの肝。
 *
 * 認証ヘッダの形式（Yellowfin 9.x REST API）:
 *   Authorization: YELLOWFIN ts=<エポックms>, nonce=<乱数>
 * トークンが必要な呼び出しでは末尾に `, token=<accessToken>` を付与する。
 *
 * 大まかな流れ:
 *   1) POST /api/refresh-tokens  … 管理者でログインし refresh/access トークンを取得
 *   2) POST /api/login-tokens    … 埋め込みユーザーの SSO ログイントークン発行
 *
 * ★ 本ファイルの値は yellowfin-all-in-one:9.17（API メディアタイプ api-v4.2）で
 *   実機検証済み。別バージョンを使う場合はメディアタイプ等を調整すること。
 */

const YF_INTERNAL_URL = (process.env.YF_INTERNAL_URL || 'http://yellowfin:8080').replace(/\/$/, '');
const YF_ADMIN_USER = process.env.YF_ADMIN_USER || 'admin@yellowfin.com.au';
const YF_ADMIN_PASSWORD = process.env.YF_ADMIN_PASSWORD || 'test';
const YF_EMBED_USER = process.env.YF_EMBED_USER || YF_ADMIN_USER;

// access トークンの簡易メモリキャッシュ（短命なので失効したら取り直す）
let cachedAccessToken = null;
let cachedAccessTokenExpiry = 0;

// Yellowfin REST API はバージョン付きメディアタイプを要求する。
// （application/json や */* では UNKNOWN_VERSION / 500 になる）
// バージョン番号は Yellowfin のリリースに対応。環境変数で上書き可能。
const API_MEDIA_TYPE = process.env.YF_API_MEDIA_TYPE || 'application/vnd.yellowfin.api-v4.2+json';

/** Authorization ヘッダ文字列を生成する */
function authHeader(token) {
  const ts = Date.now();
  const nonce = Math.floor(Math.random() * 1e16);
  let header = `YELLOWFIN ts=${ts}, nonce=${nonce}`;
  if (token) header += `, token=${token}`;
  return header;
}

/**
 * REST API 呼び出しの薄いラッパ。
 * Yellowfin の REST API は Accept/Content-Type にバージョン付き MIME を要求する。
 */
async function yfFetch(path, { method = 'GET', token, body } = {}) {
  const url = `${YF_INTERNAL_URL}${path}`;
  const headers = {
    'Authorization': authHeader(token),
    'Accept': API_MEDIA_TYPE,
    'Content-Type': API_MEDIA_TYPE,
  };
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text; // JSON でなければ生テキスト（ストーリー HTML 等）
  }

  if (!res.ok) {
    const msg = (data && (data.detail || data.title || data.message)) || `HTTP ${res.status}`;
    const err = new Error(`Yellowfin API error: ${method} ${path} -> ${msg}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

/**
 * 管理者でログインし access トークンを取得（キャッシュ付き）。
 * refresh-tokens のレスポンスには refresh トークンと、_embedded に access トークンが含まれる。
 */
async function getAccessToken({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedAccessToken && now < cachedAccessTokenExpiry) {
    return cachedAccessToken;
  }

  const data = await yfFetch('/api/refresh-tokens', {
    method: 'POST',
    body: { userName: YF_ADMIN_USER, password: YF_ADMIN_PASSWORD },
  });

  // レスポンス構造（実機確認済み）:
  //   data.securityToken (refresh) と data._embedded.accessToken.securityToken (access, JWT)
  const access =
    data?._embedded?.accessToken?.securityToken ||
    data?._embedded?.accessToken?.token ||
    data?.accessToken ||
    data?.securityToken;

  if (!access) {
    throw new Error('access トークンを取得できませんでした（レスポンス構造を api-docs で確認してください）');
  }

  cachedAccessToken = access;
  // access トークンの有効期間。Yellowfin は秒数（例: 1200）で返す。
  const expirySec = Number(data?._embedded?.accessToken?.expiry || data?.expiry);
  const ttlMs = Number.isFinite(expirySec) && expirySec > 0 ? expirySec * 1000 : 4 * 60_000;
  cachedAccessTokenExpiry = now + ttlMs - 30_000; // 30秒の安全マージン
  return access;
}

/**
 * ライセンスファイルを REST API で投入する（新規・更新とも同じ）。
 * POST /api/rpc/licence-management/upload-licence （マルチパート, フォーム項目 newLicence）
 * ライセンス未投入の状態でも admin の access トークンは取得でき、本APIで投入できる。
 */
async function uploadLicence(buffer, filename = 'yellowfin.lic') {
  return withAccessToken(async (token) => {
    const form = new FormData();
    form.append('newLicence', new Blob([buffer]), filename);
    const res = await fetch(`${YF_INTERNAL_URL}/api/rpc/licence-management/upload-licence`, {
      method: 'POST',
      // Content-Type は FormData が boundary 付きで自動設定するので指定しない
      headers: { 'Authorization': authHeader(token), 'Accept': API_MEDIA_TYPE },
      body: form,
    });
    const text = await res.text();
    let data; try { data = text ? JSON.parse(text) : text; } catch { data = text; }
    if (!res.ok) {
      const err = new Error(`upload-licence failed: HTTP ${res.status}`);
      err.status = res.status; err.body = data; throw err;
    }
    return data;
  });
}

/** access トークンが必要な呼び出しを、失効時に1回だけ再試行するヘルパ */
async function withAccessToken(fn) {
  let token = await getAccessToken();
  try {
    return await fn(token);
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      token = await getAccessToken({ force: true });
      return await fn(token);
    }
    throw err;
  }
}

// noPassword SSO 用のダミーパスワード。
// noPassword:true のとき Yellowfin はこの値を検証しないため、実パスワードは不要。
// （ただし下記の前提設定が有効であること）
const SSO_DUMMY_PASSWORD = process.env.SSO_DUMMY_PASSWORD || 'sso-no-password';

/**
 * SSO ログイントークン（securityToken）を発行する。
 * 返ってきた securityToken を JS API v3 の init / ロードに渡して埋め込みに使う。
 *
 * エンドポイント: POST /api/login-tokens
 * ボディ: { signOnUser: { userName, password(ダミー) }, noPassword: true }
 *
 * ★前提（重要）: Yellowfin 側で SIMPLE_AUTHENTICATION=TRUE が有効であること。
 *   無効だと UNSECURE_LOGON_NOT_ENABLED となり失敗する。
 *   有効化は scripts/enable-sso.sh（Configuration テーブルへ INSERT し Yellowfin 再起動）。
 *   参考: https://qiita.com/celery/items/69f8da9601277807cc34
 *
 * @param {string} userName        マッピング先の Yellowfin ユーザー名
 * @param {string[]} loginParameters 例: ["ENTRY=DASHBOARD"]（任意）
 */
async function createSsoToken(userName = YF_EMBED_USER, loginParameters = []) {
  return withAccessToken((token) =>
    yfFetch('/api/login-tokens', {
      method: 'POST',
      token,
      body: {
        signOnUser: { userName, password: SSO_DUMMY_PASSWORD },
        noPassword: true,
        loginParameters,
      },
    })
  );
}

/**
 * 発行済みの SSO ログイントークン（とそのセッション）を失効させる。
 * DELETE /api/login-tokens/{tokenId}（ログアウト時に呼ぶ）。
 */
async function deleteLoginToken(tokenId) {
  return withAccessToken((token) =>
    yfFetch(`/api/login-tokens/${encodeURIComponent(tokenId)}`, { method: 'DELETE', token })
  );
}

/**
 * 一覧レスポンスから配列を取り出す。
 * この Yellowfin の REST API は { items: [...] } 形式で返す（_embedded/直配列も一応吸収）。
 */
function pickList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (data?._embedded) {
    const firstArr = Object.values(data._embedded).find(Array.isArray);
    if (firstArr) return firstArr;
  }
  return [];
}

/** HTML タグを除去して素のテキストにする（シグナルのナラティブ用） */
function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, '').trim();
}

/** ダッシュボード一覧。JS API には dashboardPublishUUID を渡す。 */
async function listDashboards() {
  const data = await withAccessToken((token) =>
    yfFetch('/api/dashboards?size=50', { token })
  );
  return pickList(data).map((d) => ({
    id: d.dashboardPublishUUID || d.dashboardUUID,
    name: d.name || '(no name)',
    category: [d.categoryName, d.subCategoryName].filter(Boolean).join(' / '),
  }));
}

/** レポート一覧。JS API には reportPublishUUID を渡す。 */
async function listReports() {
  const data = await withAccessToken((token) =>
    yfFetch('/api/reports?size=50', { token })
  );
  return pickList(data).map((r) => ({
    id: r.reportPublishUUID || r.reportUUID,
    name: r.name || '(no name)',
    category: [r.categoryName, r.subCategoryName].filter(Boolean).join(' / '),
  }));
}

/** ストーリー一覧。本文取得には storyUuid を使う。 */
async function listStories() {
  const data = await withAccessToken((token) =>
    yfFetch('/api/stories?size=50', { token })
  );
  return pickList(data).map((s) => ({
    id: s.storyUuid,
    name: s.title || '(no title)',
    description: s.description || '',
  }));
}

/** ストーリーのメタデータ（タイトル・説明・著者等）を REST で取得。 */
async function getStory(id) {
  return withAccessToken((token) =>
    yfFetch(`/api/stories/${encodeURIComponent(id)}`, { token })
  );
}

/**
 * ストーリー本文を表示するための署名付き URL を REST で取得する。
 * /api/stories/{uuid}/body は署名付き /StoryBody.i4?...&s=... へ 302 する。
 * その Location（相対パス）を返す。ブラウザを直接そこへ飛ばせば、Yellowfin が
 * 本文 HTML をレンダリングして返す（署名トークンで認証されるため別ログイン不要）。
 */
async function getStoryBodyUrl(id) {
  return withAccessToken(async (token) => {
    const res = await fetch(`${YF_INTERNAL_URL}/api/stories/${encodeURIComponent(id)}/body`, {
      headers: { 'Authorization': authHeader(token), 'Accept': API_MEDIA_TYPE },
      redirect: 'manual',
    });
    const loc = res.headers.get('location');
    if (!loc) {
      const err = new Error(`story body: リダイレクト先が取得できません (HTTP ${res.status})`);
      err.status = res.status; throw err;
    }
    return loc; // 例: /StoryBody.i4?storyUUID=...&s=...
  });
}

/** シグナル一覧/内容を REST で取得。limit パラメータが必須。 */
async function listSignals() {
  const data = await withAccessToken((token) =>
    yfFetch('/api/signals?limit=50', { token })
  );
  return pickList(data).map((s) => ({
    id: s.signalUuid,
    title: stripHtml(s.narrativeText?.unformattedText) || '(signal)',
    value: stripHtml(s.narrativeValue?.unformattedText) || '',
    // ナラティブは Yellowfin 生成の安全な HTML。フロントでそのまま描画する。
    html: s.narrativeText?.unformattedText || '',
    date: stripHtml(s.narrativeDate?.unformattedText) || null,
  }));
}

module.exports = {
  YF_INTERNAL_URL,
  YF_EMBED_USER,
  authHeader,
  withAccessToken,
  getAccessToken,
  uploadLicence,
  createSsoToken,
  deleteLoginToken,
  listDashboards,
  listReports,
  listStories,
  getStory,
  getStoryBodyUrl,
  listSignals,
};
