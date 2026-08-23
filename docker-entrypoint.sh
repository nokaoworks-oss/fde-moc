#!/bin/sh
set -e

# 初回起動時だけ、イメージ内の defs を永続ボリュームへ複製する。
# 以後は /data/defs が正。再デプロイしても本番で作った型・業務アプリが消えない。
if [ ! -d "$FDEMOC_DEFS_DIR" ]; then
  echo "[init] defs を初期化: $FDEMOC_DEFS_DIR"
  mkdir -p "$(dirname "$FDEMOC_DEFS_DIR")"
  cp -r /app/defs.seed "$FDEMOC_DEFS_DIR"
fi

# ボリューム上のリポジトリを git が「所有者が違う」と拒否しないようにする
git config --global --add safe.directory '*'
git config --global init.defaultBranch main

exec node server.js
