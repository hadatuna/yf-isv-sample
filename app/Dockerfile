# Node 20 で fetch(undici) が標準利用できるため追加依存は express のみ
FROM node:20-alpine

WORKDIR /usr/src/app

# 依存だけ先に入れてレイヤキャッシュを効かせる
COPY package.json ./
RUN npm install --omit=dev

# アプリ本体
COPY . .

EXPOSE 3000
CMD ["node", "server.js"]
