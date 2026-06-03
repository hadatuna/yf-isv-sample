'use strict';

/**
 * 埋め込みサンプルアプリ（外部サイト相当）の Express サーバ。
 *  - public/ の静的ファイル配信
 *  - 自前のログイン（セッション）。ホストアプリ独自のユーザーで本人確認する
 *  - ログイン中ユーザーを Yellowfin ユーザーにマッピングして SSO トークンを発行
 *  - Yellowfin REST API のプロキシ（管理者資格情報はサーバ側に隠す）
 */

const path = require('path');
const express = require('express');
const session = require('express-session');
const yf = require('./lib/yellowfin');
const { authenticate } = require('./config/users');

const app = express();
const PORT = process.env.PORT || 3000;
const YF_PUBLIC_URL = (process.env.YF_PUBLIC_URL || 'http://localhost:8080').replace(/\/$/, '');

app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'yf-isv-sample-dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax' },
}));
app.use(express.static(path.join(__dirname, 'public')));

// API ハンドラの共通エラーラッパ
const wrap = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(`[API ERROR] ${req.method} ${req.path}:`, err.message);
    res.status(err.status || 500).json({
      error: err.message,
      detail: err.body || null,
    });
  });
};

// ログイン必須にするミドルウェア
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  res.status(401).json({ error: 'ログインが必要です' });
}

// --- 公開エンドポイント -----------------------------------------------------

// フロントへ渡す公開設定（ブラウザから見た Yellowfin URL）
app.get('/api/config', (req, res) => {
  res.json({ yfPublicUrl: YF_PUBLIC_URL });
});

// ログイン（ホストアプリ自身の認証。Yellowfin にはパスワードを渡さない）
app.post('/api/login', (req, res) => {
  const { username, password } = req.body || {};
  const user = authenticate(username, password);
  if (!user) {
    return res.status(401).json({ error: 'ユーザー名またはパスワードが違います' });
  }
  req.session.user = user; // { username, displayName, yfUser }
  res.json({ username: user.username, displayName: user.displayName, yfUser: user.yfUser });
});

// ログアウト：Yellowfin 側の SSO ログイントークン（とセッション）を失効させてから
// アプリ自身のセッションを破棄する。
app.post('/api/logout', wrap(async (req, res) => {
  const tokenId = req.session && req.session.lastLoginTokenId;
  if (tokenId) {
    try { await yf.deleteLoginToken(tokenId); }
    catch (e) { console.warn('[logout] login-token DELETE 失敗:', e.message); }
  }
  req.session.destroy(() => res.json({ ok: true }));
}));

// 現在のログイン状態
app.get('/api/me', (req, res) => {
  if (req.session && req.session.user) {
    const u = req.session.user;
    return res.json({ username: u.username, displayName: u.displayName, yfUser: u.yfUser });
  }
  res.status(401).json({ error: '未ログイン' });
});

// --- ここから下はログイン必須 ----------------------------------------------

// SSO: ログイン中ユーザーにマッピングされた Yellowfin ユーザーで SSO トークン発行。
// 返った securityToken を JS API v3 のロードに渡して埋め込みに使う。
app.post('/api/sso/token', requireAuth, wrap(async (req, res) => {
  const yfUser = req.session.user.yfUser;
  const token = await yf.createSsoToken(yfUser);
  // ログアウト時に失効させるため tokenId を控えておく
  if (token && token.tokenId) req.session.lastLoginTokenId = token.tokenId;
  res.json({ tokenType: 'sso', yfUser, token });
}));

// コンテンツ一覧（フロントのドロップダウンを動的生成するため）
app.get('/api/dashboards', requireAuth, wrap(async (req, res) => res.json(await yf.listDashboards())));
app.get('/api/reports', requireAuth, wrap(async (req, res) => res.json(await yf.listReports())));
app.get('/api/stories', requireAuth, wrap(async (req, res) => res.json(await yf.listStories())));

// ストーリーのメタデータを REST で取得
app.get('/api/stories/:id', requireAuth, wrap(async (req, res) => res.json(await yf.getStory(req.params.id))));

// ストーリー本文を表示する。REST API で署名付き本文URLを取得し、ブラウザ(iframe)を
// その Yellowfin URL へリダイレクトする。iframe は Yellowfin 直読みになり完全描画される。
app.get('/api/stories/:id/body', requireAuth, wrap(async (req, res) => {
  const loc = await yf.getStoryBodyUrl(req.params.id);
  res.redirect(YF_PUBLIC_URL + loc);
}));

// シグナル一覧/内容を REST で取得して返す（= REST API による埋め込み）
app.get('/api/signals', requireAuth, wrap(async (req, res) => res.json(await yf.listSignals())));

app.listen(PORT, () => {
  console.log(`yf-isv-sample app listening on http://localhost:${PORT}`);
  console.log(`  Yellowfin (browser): ${YF_PUBLIC_URL}`);
  console.log(`  Yellowfin (server) : ${yf.YF_INTERNAL_URL}`);
});
