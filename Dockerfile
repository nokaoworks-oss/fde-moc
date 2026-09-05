# FDE_moc をコンテナで動かす。
#
# 前提が2つある:
#  - git バイナリが要る（defs のブランチ分離が実の Git で動くため）
#  - 消えないボリューム /data が要る（DuckDB・ブランチ用Git・バックアップ・defs 実体）
# そのため Vercel 等のサーバーレスでは動かない。常駐プロセス＋永続ディスクが必要。
#
# ベースは Debian slim。Oracle Cloud の Ampere(ARM64) でも DuckDB の
# linux-arm64 バイナリがそのまま使える。

FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-slim AS runner
# git は defs のブランチ分離に必須。ca-certificates は外部API取得用。
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    FDEMOC_DATA_DIR=/data \
    FDEMOC_DEFS_DIR=/data/defs

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# standalone のトレースは DuckDB の JS までしか拾わず、実体の共有ライブラリ
# （libduckdb.so）を取りこぼす。プラットフォーム別パッケージごと丸ごと入れる。
COPY --from=deps /app/node_modules/@duckdb ./node_modules/@duckdb
COPY --from=builder /app/public ./public
# 初回起動時に /data/defs へ複製する種（複製の判断は lib/storage/seed.ts）。
# 置き場をアプリ側の既定（cwd/defs）に合わせてあるので、FDEMOC_DEFS_DIR を
# 外した構成でもそのまま読める。以後は永続ボリューム側が正となる。
COPY --from=builder /app/defs ./defs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME ["/data"]
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
