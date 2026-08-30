# 手元の PC で FDE_moc を本番モードで動かす。
#
# 127.0.0.1 にだけ待ち受ける。アプリ自体に認証が無いため、社内 LAN にも出さない。
# 他の人に使ってもらう段になったら Cloudflare Tunnel を前に立てる
# (knowledge/deploy-to-server.md)。
#
# 使い方:
#   powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1
#
# ログオン時の自動起動は knowledge/run-on-local-pc.md を参照。

$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

# ログは永続データと同じ場所へ (FDEMOC_DATA_DIR で移せる)
$dataDir = if ($env:FDEMOC_DATA_DIR) { $env:FDEMOC_DATA_DIR } else { Join-Path $env:LOCALAPPDATA "fdemoc" }
$logDir = Join-Path $dataDir "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "app.log"

# 未ビルド、またはソース更新後にビルドを忘れている場合に備える
if (-not (Test-Path ".next\BUILD_ID")) {
  "[$(Get-Date -Format s)] ビルドします" | Tee-Object -FilePath $log -Append
  npm run build 2>&1 | Tee-Object -FilePath $log -Append
}

"[$(Get-Date -Format s)] 起動 http://127.0.0.1:3000  データ $dataDir" | Tee-Object -FilePath $log -Append
$env:NODE_ENV = "production"
npm run start -- -H 127.0.0.1 -p 3000 2>&1 | Tee-Object -FilePath $log -Append
