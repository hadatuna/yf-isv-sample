#!/usr/bin/env bash
#
# ワンショット起動スクリプト。
#   1) docker compose up -d   （初回はイメージ pull に時間がかかる）
#   2) Yellowfin の起動完了を待つ
#   3) ライセンスを REST API で投入
#   4) パスワードなし SSO を許可（DB 投入 + Yellowfin 再起動）
#   5) 再起動後の起動完了を待つ
#
# 各ステップは冪等なので、再実行しても問題ない。
#
# 使い方:
#   ./start.sh [ライセンスファイル]      # 省略時は license/yellowfin.lic
#   待ち時間を変える:  WAIT_MINUTES=45 ./start.sh
#
set -euo pipefail
cd "$(dirname "$0")"

# .env があればポート等の設定を読む（無ければ既定値）
[ -f .env ] && set -a && . ./.env && set +a
YF_PORT="${YF_HOST_PORT:-8080}"
APP_PORT="${APP_HOST_PORT:-3000}"
LIC_FILE="${1:-license/yellowfin.lic}"
WAIT_MINUTES="${WAIT_MINUTES:-30}"
WAIT_RETRIES=$(( WAIT_MINUTES * 60 / 5 ))

if [ ! -f "$LIC_FILE" ]; then
  echo "✗ ライセンスが見つかりません: $LIC_FILE" >&2
  echo "  license/ にライセンスファイルを置いてから再実行してください。" >&2
  exit 1
fi

# ポート使用チェック（使用中でも本サンプル自身の可能性があるので警告のみ）
check_port() {
  if command -v lsof >/dev/null 2>&1 && lsof -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "⚠ ポート $1 は既に使用中です。別アプリが使っている場合は .env で $2 を変更してください。" >&2
    echo "  （本サンプルを既に起動している場合はこの警告は無視して構いません）" >&2
  fi
}
check_port "$YF_PORT" YF_HOST_PORT
check_port "$APP_PORT" APP_HOST_PORT

# 失敗時の診断情報を表示
diagnose() {
  echo "" >&2
  echo "---- 診断情報 ----" >&2
  docker compose ps >&2 2>/dev/null || true
  echo "---- yellowfin ログ(末尾60行) ----" >&2
  docker compose logs --tail=60 yellowfin >&2 2>/dev/null || true
  echo "" >&2
  echo "よくある原因:" >&2
  echo "  - Docker のメモリ不足（Yellowfin は 4GB 必要。Docker Desktop の Memory を 6GB 以上に）" >&2
  echo "  - 初回ブートが遅い（遅いマシン/ディスク, Apple Silicon の amd64 エミュレーション）" >&2
  echo "  - ポート競合（${YF_PORT} / ${APP_PORT} が他のアプリで使用中）" >&2
}

# Yellowfin のログイン画面が応答するまで待つ
wait_yellowfin() {
  local label="$1"
  echo "==> Yellowfin の起動を待っています（${label} / 最大 ${WAIT_MINUTES} 分）..."
  for i in $(seq 1 "$WAIT_RETRIES"); do
    if curl -sf -o /dev/null "http://localhost:${YF_PORT}/logon.i4" 2>/dev/null; then
      echo "    起動完了"
      return 0
    fi
    sleep 5
  done
  echo "✗ Yellowfin が起動しませんでした（${WAIT_MINUTES}分でタイムアウト）" >&2
  diagnose
  exit 1
}

echo "==> [1/5] コンテナを起動します"
echo "    ※ 初回はイメージ(約3.8GB)の取得に数分〜十数分かかることがあります。"
docker compose up -d || { echo "✗ コンテナの起動に失敗しました" >&2; diagnose; exit 1; }

echo "==> [2/5] 起動待ち"
wait_yellowfin "初回起動"

echo "==> [3/5] ライセンスを投入します"
# 起動直後はリポジトリDB初期化中のことがあるので数回リトライ
for attempt in 1 2 3 4 5; do
  if ./scripts/load-license.sh "$LIC_FILE"; then
    break
  fi
  echo "    ライセンス投入を再試行します（${attempt}/5）..."
  sleep 10
  [ "$attempt" = 5 ] && { echo "✗ ライセンス投入に失敗しました" >&2; diagnose; exit 1; }
done

echo "==> [4/5] パスワードなし SSO を許可します（Yellowfin を再起動します）"
./scripts/enable-sso.sh

echo "==> [5/5] 再起動後の起動待ち"
wait_yellowfin "SSO 設定の反映後"

echo ""
echo "✓ 準備完了！"
echo "  サンプルアプリ : http://localhost:${APP_PORT}   （alice/alice123 または bob/bob123）"
echo "  Yellowfin 本体 : http://localhost:${YF_PORT}     （admin@yellowfin.com.au / test）"
