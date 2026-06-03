#!/usr/bin/env bash
#
# Yellowfin で「パスワードなし SSO」を許可するための設定を投入するスクリプト。
# all-in-one イメージ内の PostgreSQL（リポジトリDB）に SIMPLE_AUTHENTICATION=TRUE を入れ、
# 設定を反映させるため Yellowfin を再起動する。
#
# ★ このイメージはデータを永続化しないため、`docker compose up` でコンテナを
#    作り直すたびに、ライセンス投入後に本スクリプトを1回実行する必要がある。
#    （restart では消えないが、down→up では消える）
#
# 使い方:
#   ./scripts/enable-sso.sh
#
# 内部 PostgreSQL は OS ユーザー postgres による peer 認証で接続する（DB: yellowfin）。
# 構成が異なる場合は下の変数を環境変数で上書きする。
#   YF_SERVICE  (default: yellowfin)   docker compose のサービス名
#   YF_DB_NAME  (default: yellowfin)   リポジトリDB名
#   YF_OS_USER  (default: postgres)    psql を実行する OS ユーザー（peer 認証用）
#
set -euo pipefail
cd "$(dirname "$0")/.."

SERVICE="${YF_SERVICE:-yellowfin}"
DB_NAME="${YF_DB_NAME:-yellowfin}"
OS_USER="${YF_OS_USER:-postgres}"

echo "==> ${SERVICE} の PostgreSQL(${DB_NAME}) に SIMPLE_AUTHENTICATION=TRUE を投入します"

# SQL は scripts/enable-sso.sql を標準入力で流し込む（Windows の .bat と同一方式）
docker compose exec -T -u "${OS_USER}" "${SERVICE}" psql -d "${DB_NAME}" -v ON_ERROR_STOP=1 < scripts/enable-sso.sql

echo "==> 投入結果:"
docker compose exec -T -u "${OS_USER}" "${SERVICE}" psql -d "${DB_NAME}" -tAc \
  "select ConfigCode||'='||ConfigData from Configuration where ConfigCode='SIMPLE_AUTHENTICATION';"

echo "==> 設定反映のため Yellowfin を再起動します（数分かかる場合があります）"
docker compose restart "${SERVICE}"

echo "==> 完了。http://localhost:3000 でログイン → SSO タブを試してください。"
