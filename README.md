# Yellowfin 埋め込みサンプル (yf-isv-sample)

外部サイトに Yellowfin を組み込むための、**実際に動く最小サンプル**です。
Yellowfin 本体（インストール直後の素の状態）と、埋め込み側のサンプルアプリの
**両方を Docker で起動**できるため、zip / git clone でそのまま渡せます。

埋め込みで見せているもの:

| # | 内容 | 使用 API |
|---|------|----------|
| ① | Yellowfin との SSO（シングルサインオン） | **REST API** |
| ② | ダッシュボードの埋め込み | **JavaScript API v3** |
| ③ | レポートの埋め込み | **JavaScript API v3** |
| ④ | ストーリーの埋め込み | **REST API** |
| ⑤ | シグナルの埋め込み | **REST API** |

---

## 構成

```
yf-isv-sample/
├─ start.sh                # ★ワンショット起動（macOS/Linux）
├─ start.bat              #  ★ワンショット起動（Windows）
├─ docker-compose.yml      # yellowfin(本体) + app(サンプル) の2コンテナ
├─ .env.example            # 設定（コピーして .env を作る）
├─ license/                # ライセンスファイル置き場（yellowfin.lic）
├─ scripts/
│  ├─ load-license.sh      # ライセンスを REST API で投入
│  ├─ enable-sso.sh        # SIMPLE_AUTHENTICATION を投入し Yellowfin 再起動
│  └─ enable-sso.sql       # 上記の SQL 本体
└─ app/                    # 埋め込み側サンプル(Node.js + Express)
   ├─ server.js            #   静的配信 + REST プロキシ + SSO + ログイン
   ├─ lib/yellowfin.js     #   Yellowfin REST API クライアント
   ├─ config/users.js      #   デモ用ユーザー（ホストアプリ自身のユーザー）
   ├─ scripts/load-license.js  # ライセンス投入（コンテナ内で実行）
   └─ public/              #   タブ UI（HTML/JS/CSS）
```

> ✅ 本サンプルは `yellowfin-all-in-one:9.17`（API メディアタイプ api-v4.2）実機で、5機能すべて
> （SSO・ダッシュボード・レポート・ストーリー・シグナル）がブラウザ描画まで動作することを確認済みです。

- **app コンテナ**（外部サイト相当）は **自前のログイン画面**を持ち、独自ユーザーで本人確認します。
- ログイン成功後、その**ユーザーを Yellowfin ユーザーにマッピング**し、サーバ側が REST API
  （管理者で認証 → ログイントークン発行）で **SSO** を実施します。
  **ユーザーのパスワードも Yellowfin 管理者の資格情報も、ブラウザ／Yellowfin には渡しません。**
- ブラウザは Yellowfin から JS API v3 を読み込み、ダッシュボード/レポートを `<div>` に埋め込みます。
- ストーリー/シグナルは app コンテナが REST API で取得し、その結果を画面に描画します。

### SSO のしくみ（重要）

```
[ユーザー] --(自前ID/PW)--> [サンプルアプリ] --(管理者API資格情報 + ユーザー名)--> [Yellowfin]
                                  本人確認            ログイントークン発行(noPassword)
```

エンドユーザーは Yellowfin の資格情報を入力しません。サンプルアプリが本人確認し、
ログイン中ユーザーにマッピングされた Yellowfin ユーザーとしてセッションを発行します。
これが「再ログイン不要（シングルサインオン）」の埋め込みです。

> マッピング定義は `app/config/users.js`（デモ用ハードコード）にあります。
> 既定ではデモユーザー全員を `admin@yellowfin.com.au` にマッピングしているため、
> インストール直後の Yellowfin でもそのまま動きます。実運用では Yellowfin 側に
> 閲覧用ユーザーを作り、ここを個別の Yellowfin ユーザーに変更してください。

---

## 必要なもの

- **Docker Desktop**（Docker Engine + Docker Compose 同梱）
  - macOS / Windows: https://www.docker.com/products/docker-desktop/
  - Linux: Docker Engine + Compose プラグイン https://docs.docker.com/engine/install/
  - インストール後、ターミナル（Windows はコマンドプロンプト）で
    `docker compose version` が表示されれば準備 OK です。
  - Windows は WSL2 の有効化を求められる場合があります（Docker Desktop の案内に従ってください）。
- **Yellowfin のライセンスファイル**（**別途入手**してください）
- **メモリ目安 6GB 以上**（Yellowfin に 4GB 割り当て）。Docker Desktop の設定で
  割り当てメモリが少ない場合は引き上げてください（Settings > Resources）。

---

## 使い方

### 1. ライセンスを配置

`license/yellowfin.lic` としてライセンスファイルを置きます。

（必要ならポート変更などのため `cp .env.example .env` で設定ファイルを用意。通常は不要です。）

### 2. 起動（ワンショット）

**macOS / Linux:**

```bash
./start.sh
```

**Windows:**

```bat
start.bat
```

（`start.bat` はダブルクリックでも実行できます。Docker Desktop と Windows 10/11 同梱の
`curl` が必要です。）

これ1つで次をすべて自動で行います:

1. `docker compose up -d`（コンテナ起動）
2. Yellowfin の起動完了を待機
3. **ライセンスを REST API で投入**
4. **パスワードなし SSO を許可**（`SIMPLE_AUTHENTICATION` を投入し Yellowfin を再起動）
5. 再起動後の起動完了を待機

`✓ 準備完了！` と表示されれば使えます。

> ⏳ **初回はイメージ(約3.8GB)の取得に数分〜十数分**かかります（回線次第）。その後の Yellowfin の
> 初回ブートにも数分かかります。`start.sh` / `start.bat` は既定で **最大30分**待ちます
> （変更する場合は `WAIT_MINUTES=45 ./start.sh` のように指定）。

> ⚠️ **all-in-one イメージは DB を永続化しません。** `docker compose down` で作り直したら、
> もう一度 `./start.sh` を実行してください（ライセンス投入と SSO 許可を再適用します）。
> `restart` では消えません。

> 個別に実行したい場合（高度な用途）:
> ```bash
> docker compose up -d
> ./scripts/load-license.sh        # ライセンスを REST API で投入
> ./scripts/enable-sso.sh          # SIMPLE_AUTHENTICATION 投入 + Yellowfin 再起動
> ```
> SSO 許可が無いと SSO 時に `UNSECURE_LOGON_NOT_ENABLED` で失敗します。
> 内部 PostgreSQL は OS ユーザー `postgres`・DB `yellowfin`（peer 認証）で接続します。
> 構成が違う場合は `YF_DB_NAME` / `YF_OS_USER` を環境変数で上書きするか、
> `scripts/enable-sso.sql` を任意の DB クライアントで実行してください。

### ポート番号を変えたい場合（.env）

既定では Yellowfin が `8080`、サンプルアプリが `3000` を使います。別ポートにしたいときは、
`.env.example` をコピーして `.env` を作り、ポートを書き換えます。

```bash
cp .env.example .env
```

`.env` を編集します（例: Yellowfin を 9090、アプリを 3001 にする場合）:

```bash
YF_HOST_PORT=9090
APP_HOST_PORT=3001
# ↓ ブラウザから見た Yellowfin の URL。YF_HOST_PORT を変えたら必ずここも合わせる
YF_PUBLIC_URL=http://localhost:9090
```

- **重要**: `YF_HOST_PORT` を変えたら **`YF_PUBLIC_URL` も同じポートに**してください
  （ブラウザが JS API を読み込む URL のため。ここがズレると埋め込みが動きません）。
- `start.sh` / `start.bat` は `.env` のポートを自動で読み取って待機・案内します。
- 変更後は `docker compose down` してから `./start.sh`（`start.bat`）を再実行してください。

### 3. サンプルアプリを開く

ブラウザで **http://localhost:3000** を開きます。まず**ログイン画面**が出ます。

デモ用アカウント（サンプルアプリ自身のユーザー。Yellowfin のものではありません）:

| ユーザー名 | パスワード |
|-----------|-----------|
| `alice`   | `alice123` |
| `bob`     | `bob123`   |

ログインすると、上部のタブを順に試せます。

1. **① SSO** … 「SSO トークンを取得」を押す → ログインユーザーがどの Yellowfin ユーザーに
   マッピングされたか、発行トークンが表示され、接続バッジが緑になる
2. **② ダッシュボード** … 一覧から選び「埋め込む」
3. **③ レポート** … 同上
4. **④ ストーリー** … 一覧から選び「表示」
5. **⑤ シグナル** … 「シグナルを取得」

右上の「ログアウト」で別ユーザーに切り替えられます。ログアウト時は次の3つを破棄します:

- ブラウザの Yellowfin JS API セッション（`yellowfin.logoff()`）
- サーバ側の SSO ログイントークン（`DELETE /api/login-tokens/{tokenId}`）
- サンプルアプリ自身のログインセッション（`req.session.destroy()`）

---

## 動作確認（コマンド）

```bash
# サンプルアプリ経由で SSO トークンが取れるか
curl -s -X POST http://localhost:3000/api/sso/token | head

# コンテンツ一覧が取れるか
curl -s http://localhost:3000/api/dashboards | head
curl -s http://localhost:3000/api/reports | head
```

---

## うまく動かないときの確認ポイント

### 起動がタイムアウトする / Yellowfin が立ち上がらない

`start.sh` / `start.bat` がタイムアウトした場合、スクリプトが診断情報（`docker compose ps` と
yellowfin ログ末尾）を表示します。よくある原因は次の通りです。

- **Docker のメモリ不足（最有力）**: Yellowfin は 4GB 必要です。Docker Desktop の
  Settings > Resources > Memory を **6GB 以上**にしてください。少ないと JVM が起動できず
  延々と立ち上がりません。
- **初回ブートが遅い**: 遅いマシン/ディスク、特に Apple Silicon の amd64 エミュレーション
  (Rosetta) では初回ブートに時間がかかります。`WAIT_MINUTES=45 ./start.sh` で待ち時間を
  延ばせます。`docker compose logs -f yellowfin` で進行中か確認してください。
- **ポート競合**: `8080` / `3000` が他のアプリで使用中だと起動に失敗します。`docker compose ps`
  で `Exited` になっていないか確認し、上記「ポート番号を変えたい場合」で別ポートに変更してください。
- **イメージ取得の失敗**: ネットワーク/プロキシで pull が途中失敗していないか、手順1のログを確認。

手動で状態を見るコマンド:

```bash
docker compose ps                          # Up(healthy) か Exited か
docker compose logs --tail=80 yellowfin    # 起動の止まっている箇所・OOM 等
docker stats --no-stream                   # メモリが上限に張り付いていないか
```

### API / 埋め込みまわり

> このサンプルは `yellowfinbi/yellowfin-all-in-one:9.17` で実機検証済みです（イメージは
> `docker-compose.yml` でこのタグに固定。`.env` の `YF_IMAGE_TAG` で変更可）。
> 別バージョンを使う場合に差が出やすいのは以下の点です。

- **API メディアタイプ**: REST API は `application/vnd.yellowfin.api-v4.2+json` を
  Accept/Content-Type に要求します（`application/json` だと `UNKNOWN_VERSION`）。
  バージョンが違う場合は環境変数 `YF_API_MEDIA_TYPE` で上書きできます
  （`app/lib/yellowfin.js`）。
- **SSO トークン発行が失敗する**: まず `./start.sh`（または `./scripts/enable-sso.sh`）で
  `SIMPLE_AUTHENTICATION=TRUE` が投入済みか確認してください（未設定だと
  `UNSECURE_LOGON_NOT_ENABLED`）。SSO は
  `POST /api/login-tokens`（ボディ `{ signOnUser:{userName,password(ダミー)}, noPassword:true }`）
  を使います（`app/lib/yellowfin.js` の `createSsoToken`）。
- **ダッシュボード/レポートに Yellowfin のログイン画面が出る**: JS API は
  `yellowfin.newSession(token)` で SSO トークンからセッションを確立してから
  `loadDashboard/loadReport` を呼ぶ必要があります（`app/public/app.js` の `ensureSession`）。
  ロード関数の ID 引数名は `app/public/app.js` 冒頭の `JSAPI` 定数に集約しています。
- **ストーリー本文が空白**: 本文(StoryBody.i4)の描画には Yellowfin セッションが必要です。
  本サンプルは表示前に `ensureSession()` を呼んで対処しています。
- **CORS / 埋め込みが拒否される**: 既定では `http://localhost:3000` からの埋め込みは通ります。
  別ホスト/ポートに変えた場合は、Yellowfin 管理コンソールの統合設定（JS API / 信頼ホスト /
  CORS）で許可してください。
- **シグナル / ストーリーが空**: 素のインストールでも Ski Team のサンプルが入っており、
  通常はストーリー1件・シグナル多数が表示されます。出ない場合は Yellowfin 側でサンプル
  コンテンツが読み込まれているか確認してください。

---

## 停止 / クリーンアップ

```bash
docker compose down        # 停止（Yellowfin のデータは消えます）
```

---

## 参考リンク

- REST API: https://wiki.yellowfin.co.jp/space/yfcurrent/1903272/REST+API
- JavaScript API v3: https://wiki.yellowfin.co.jp/space/yfcurrent/1905938/JavaScript+API+v3
- API リファレンス: https://developers.yellowfinbi.com/dev/api-docs/current/
- Docker イメージ: https://hub.docker.com/r/yellowfinbi/yellowfin-all-in-one
- パスワードなし SSO の解説（SIMPLE_AUTHENTICATION の投入）:
  - https://qiita.com/celery/items/69f8da9601277807cc34
  - https://qiita.com/ExtremeCarvFJ/items/989a3c2bfa34ccdd177f
