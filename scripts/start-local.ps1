$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

$dataDir = if ($env:FDEMOC_DATA_DIR) { $env:FDEMOC_DATA_DIR } else { Join-Path $env:LOCALAPPDATA "fdemoc" }
$logDir = Join-Path $dataDir "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "app.log"

if (-not (Test-Path ".next\BUILD_ID")) {
  "[$(Get-Date -Format s)] ビルドします" | Tee-Object -FilePath $log -Append
  npm run build 2>&1 | Tee-Object -FilePath $log -Append
}

"[$(Get-Date -Format s)] 起動 http://127.0.0.1:3000  データ $dataDir" | Tee-Object -FilePath $log -Append
$env:NODE_ENV = "production"
npm run start -- -H 127.0.0.1 -p 3000 2>&1 | Tee-Object -FilePath $log -Append
