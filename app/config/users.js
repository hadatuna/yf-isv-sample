'use strict';

/**
 * ホストアプリ（このサンプル）自身のユーザーストア。
 * -----------------------------------------------------------------------------
 * これは「外部サイト側」が独自に管理するユーザーの例（デモ用ハードコード）。
 *
 *  - password : このサンプルアプリにログインするためのパスワード。
 *               ★ Yellowfin には渡さない。アプリ側で本人確認するだけ。
 *  - yfUser   : ログイン成功後に SSO でマッピングする Yellowfin 側のユーザー名。
 *               サーバが管理者 API 資格情報を使い、この yfUser として
 *               Yellowfin のログイントークンを発行する（パスワード不要＝SSO）。
 *
 * 既定では全員を admin@yellowfin.com.au にマッピングしている。
 * インストール直後の Yellowfin には admin しか居ないため、これで「そのまま動く」。
 * 実運用では、Yellowfin 側に閲覧用ユーザーを作成し、ここを個別の yfUser に変える。
 */

const DEFAULT_YF_USER = process.env.YF_EMBED_USER || 'admin@yellowfin.com.au';

const users = [
  {
    username: 'alice',
    password: 'alice123',
    displayName: 'Alice（営業部）',
    yfUser: DEFAULT_YF_USER,
  },
  {
    username: 'bob',
    password: 'bob123',
    displayName: 'Bob（経営企画）',
    yfUser: DEFAULT_YF_USER,
  },
];

/** username/password を検証し、一致すればユーザー情報を返す（無ければ null） */
function authenticate(username, password) {
  const u = users.find((x) => x.username === username && x.password === password);
  if (!u) return null;
  // パスワードは外に出さない
  return { username: u.username, displayName: u.displayName, yfUser: u.yfUser };
}

module.exports = { users, authenticate };
