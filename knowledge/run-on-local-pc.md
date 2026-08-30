---
type: runbook
title: 手元の PC で動かす
description: 認証なしでも安全に、会計アプリを自分の PC で常時使えるようにする
resource: scripts/start-local.ps1
tags: [運用, windows, ローカル]
timestamp: 2026-08-23
---

# 手元の PC で動かす

利用者が自分ひとりの間は、**外に出さずに手元の PC で動かす**のが最も安全で手間が少ない。
アプリにはまだ認証が無いので、「公開しない」こと自体が最大の防御になる。

## 起動

```
powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1
```

- `http://127.0.0.1:3000` で開く
- **127.0.0.1 にだけ待ち受ける**。同じ Wi-Fi の他の端末からも見えない
- 未ビルドなら自動でビルドしてから起動する
- ログは `%LOCALAPPDATA%\fdemoc\logs\app.log`

`npm run dev` は開発用。日常利用は必ず本番モード（このスクリプト）で動かす。
起動が速く、再コンパイルで固まることもない。

## ログオン時に自動で起動させる

毎回コマンドを打たなくて済むよう、タスクスケジューラに登録する。
**PC の設定を変えるので、実行するかどうかは自分で判断すること。**

```powershell
$action  = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\Users\ns080\Documents\FDE_moc\scripts\start-local.ps1"
$trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "FDE_moc" -Action $action -Trigger $trigger `
  -Description "会計アプリをログオン時に起動する"
```

止めるとき・外すとき:

```powershell
Stop-ScheduledTask     -TaskName "FDE_moc"
Unregister-ScheduledTask -TaskName "FDE_moc" -Confirm:$false
```

## 更新したとき

```
git pull
npm ci
npm run build
```

そのあとタスクを再起動する（またはスクリプトを起動し直す）。

## バックアップ

`/backups` 画面から取得・復元できる。取得先は `%LOCALAPPDATA%\fdemoc\snapshots`。

**同じディスクにあるので、ディスクごと失うと消える。** 最も簡単な対策は、
`FDEMOC_DATA_DIR` を OneDrive などの同期フォルダ配下に向けること。

```powershell
[Environment]::SetEnvironmentVariable("FDEMOC_DATA_DIR", "$env:OneDrive\fdemoc", "User")
```

設定したら、既存の `%LOCALAPPDATA%\fdemoc` の中身を新しい場所へ移してから起動する。
詳細は [データの永続化とバックアップ](/data-durability.md)。

## 他の人にも使ってもらう段になったら

このままポートを開けてはいけない（認証が無い）。
[サーバへ出すとき](/deploy-to-server.md) の手順で、Cloudflare Tunnel + Access を前に立てる。
その構成は手元の PC のままでも使えるので、いきなり VPS を借りる必要はない。
