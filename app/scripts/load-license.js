'use strict';

/**
 * ライセンスを REST API で投入する（コンテナ内で実行）。
 * マウントされた /license のファイルを読み、yf.uploadLicence で送る。
 * ホスト OS に依存しない（base64 等の外部コマンド不要）。
 *
 * 実行例:
 *   docker compose exec -T -e LICENSE_PATH=/license/yellowfin.lic app node scripts/load-license.js
 */

const fs = require('fs');
const path = require('path');
const yf = require('../lib/yellowfin');

const file = process.env.LICENSE_PATH || '/license/yellowfin.lic';

if (!fs.existsSync(file)) {
  console.error('ライセンスが見つかりません（コンテナ内パス）:', file);
  console.error('ホストの license/ にファイルを置いているか確認してください。');
  process.exit(1);
}

const buf = fs.readFileSync(file);
yf.uploadLicence(buf, path.basename(file))
  .then(() => console.log('==> ライセンス投入 OK'))
  .catch((e) => { console.error('投入失敗:', e.message); process.exit(1); });
