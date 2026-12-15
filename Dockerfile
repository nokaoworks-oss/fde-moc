FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM builder AS seed
ARG WITH_SAMPLE_DEFS=false
RUN if [ "$WITH_SAMPLE_DEFS" != "true" ]; then       rm -rf /app/defs /app/.next/standalone/defs && mkdir -p /app/defs;     fi
RUN find /app/.next/standalone -name "*.test.*" -type f -delete

FROM node:24-slim AS runner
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
COPY --from=deps /app/node_modules/@duckdb ./node_modules/@duckdb

COPY --from=seed /app/defs ./defs
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME ["/data"]
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
