#!/bin/sh
set -e

# 初回の defs 配布はアプリ側（lib/storage/seed.ts）が行う。ここではやらない。
#   - ここの判定は「ディレクトリが無いとき」だったので、ボリュームが
#     空ディレクトリとして載ると配られなかった（named volume や subPath で起きる）
#   - コンテナ以外の起動（systemd 等）ではこのスクリプトを通らない
# 同じ判断を 2 か所に置くと必ず片方だけ直る。アプリ側の 1 か所に寄せる。

# ボリューム上のリポジトリを git が「所有者が違う」と拒否しないようにする
git config --global --add safe.directory '*'
git config --global init.defaultBranch main

exec node server.js
