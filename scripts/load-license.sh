#!/usr/bin/env bash
#
# ライセンスファイルを Yellowfin に REST API で投入する。
# license/ は app コンテナの /license にマウントされており、コンテナ内の Node が
# 直接読み込んで投入するため、ホスト OS 依存のコマンド（base64 等）は不要。
#
# 使い方:
#   ./scripts/load-license.sh [ファイル名]
#   （省略時は yellowfin.lic。license/ 内のファイル名を指定する）
#
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="$(basename "${1:-yellowfin.lic}")"
echo "==> license/${NAME} を Yellowfin に REST API で投入します"

docker compose exec -T -e "LICENSE_PATH=/license/${NAME}" app node scripts/load-license.js
