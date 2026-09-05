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

# 同梱するものを決める段。ここで落としておけば最終イメージのどのレイヤにも残らない
# （runner で COPY したあとに rm すると、消す前のレイヤから取り出せてしまう）。
FROM builder AS seed
ARG WITH_SAMPLE_DEFS=true
# standalone のトレースは defs/*.json も拾う（実行時に読むため）。
# /app/defs だけ消しても .next/standalone/defs が残り、COPY は既存を消さないので
# あとから空をかぶせても効かない。**両方**落とす。
RUN if [ "$WITH_SAMPLE_DEFS" != "true" ]; then       rm -rf /app/defs /app/.next/standalone/defs && mkdir -p /app/defs;     fi
# トレースはテストファイルも拾うことがある（実測: lib/tenants/known.test.ts）。
# 製品ではないものを配らない。加えて vitest がイメージ内の複製を拾うのも防ぐ。
RUN find /app/.next/standalone -name "*.test.*" -type f -delete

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

COPY --from=seed /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# standalone のトレースは DuckDB の JS までしか拾わず、実体の共有ライブラリ
# （libduckdb.so）を取りこぼす。プラットフォーム別パッケージごと丸ごと入れる。
COPY --from=deps /app/node_modules/@duckdb ./node_modules/@duckdb
COPY --from=builder /app/public ./public

# 初回起動時に /data/defs へ複製する種（複製の判断は lib/storage/seed.ts）。
# 置き場をアプリ側の既定（cwd/defs）に合わせてあるので、FDEMOC_DEFS_DIR を
# 外した構成でもそのまま読める。以後は永続ボリューム側が正となる。
#
# 顧客に配るイメージでは false にすること。
# このリポジトリの defs/ は会計・製造の**見本**なので、そのまま配ると
#   - 初回ログインで自分に関係のない 9 型・12 アプリが並ぶ
#   - 参照先のデータが無いので「パイプラインの整合性」が 42 件の NG を出す
#     （実測。「不要なら defs/pipelines/pl_xxx.json を削除してください」が 42 回並ぶ）
# 既定を true にしてあるのは、手元・社内のドッグフーディング環境を壊さないため。
#   docker build --build-arg WITH_SAMPLE_DEFS=false -t fdemoc .
COPY --from=seed /app/defs ./defs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME ["/data"]
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
