---
type: runbook
title: Oracle Cloud + Cloudflare へのデプロイ
description: 3名で使う会計アプリを、受信ポートを一つも開けずに常時稼働させる手順
resource: docker-compose.yml
tags: [運用, デプロイ, oracle-cloud, cloudflare, 認証]
timestamp: 2026-08-23
---

# Oracle Cloud + Cloudflare へのデプロイ

## 構成

```
[利用者のブラウザ]
      │ HTTPS
[Cloudflare Access]      ← Google ログインで許可した人だけ通す
      │ Tunnel（VM から外向きに張る接続）
[Oracle Cloud VM]
      └ docker compose
          ├ app         Next.js（127.0.0.1:3000 のみ）
          └ cloudflared トンネル
        永続ボリューム /data … DuckDB・defs・ブランチ用Git・スナップショット
```

**VM の受信ポートは SSH 以外ひとつも開けない。** `cloudflared` が VM 側から Cloudflare へ
外向きに接続するため、グローバル IP をスキャンされても何も見えない。TLS 証明書も
Cloudflare 側が持つので更新運用が発生しない。

## なぜサーバーレス（Vercel / Render 無料枠）では動かないか

1. `lib/branches/git.ts` が **`git` コマンドを実際に起動**する
2. 型や業務アプリを作ると **`defs/` にファイルを書く**（サーバーレスは読み取り専用）
3. DuckDB は**ネイティブモジュール＋ファイル 1 個**（環境が使い捨てだとデータが消える）

必要なのは「常駐プロセス＋消えないディスク」。逆にこれさえあれば、3 名程度なら
DuckDB のままで足りる（Postgres への移行は複数インスタンス化＝SaaS 展開時の話）。

## 費用

Oracle Cloud Always Free と Cloudflare Zero Trust 無料枠（50ユーザーまで）で運用費は 0 円。
**ドメインだけ 1 つ必要**（Cloudflare Access は `trycloudflare.com` の使い捨て URL には掛けられない）。
Cloudflare Registrar は原価販売で `.com` が年 1,500 円前後。既存ドメインがあれば不要。

## 手順

### 1. Oracle Cloud に VM を作る

- リージョンは東京か大阪
- シェイプ **VM.Standard.A1.Flex（Ampere / ARM64）** で **2 OCPU / 12GB**
  （Always Free 枠は合計 4 OCPU / 24GB まで）
- イメージ **Ubuntu 24.04**、ブートボリューム 50GB
- SSH 公開鍵を登録

> Ampere は人気で在庫切れになることがある。その場合は
> `VM.Standard.E2.1.Micro`（AMD / 1GB RAM）でも動くが、**メモリ 1GB ではイメージのビルドが落ちる**。
> その場合は下の「ビルドを GitHub Actions に逃がす」を使う。

### 2. Docker を入れる

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker $USER   # 一度ログアウトして入り直す
```

### 3. Cloudflare 側の準備

1. ドメインを Cloudflare に追加（ネームサーバーを Cloudflare のものに変更）
2. **Zero Trust → Networks → Tunnels → Create a tunnel**（Cloudflared 方式）
   - トンネル名を付けると **トークン**が表示される。これを控える
   - Public hostname に `kaikei.example.com` → Service `http://app:3000` を設定
3. **Zero Trust → Access → Applications → Add an application**（Self-hosted）
   - ドメインに同じホスト名を指定
   - Policy: Action=Allow、Include=**Emails** に利用する 3 名のメールアドレスを列挙
   - ログイン方法は Google か One-time PIN（メールに届くコード）。どちらも無料

### 4. アプリを起動する

```bash
git clone <このリポジトリ> fdemoc && cd fdemoc
echo "TUNNEL_TOKEN=<控えたトークン>" > .env
docker compose up -d --build
```

初回起動でイメージ内の `defs` が `/data/defs` へ複製される。**以後は `/data` 側が正**なので、
再デプロイしても本番で作った型・業務アプリは消えない。

`https://kaikei.example.com` を開くと Cloudflare のログイン画面が出て、
許可した 3 名だけがアプリに入れる。

### 5. 手元の帳簿をサーバへ移す

デプロイ直後のインスタンスは**空**なので、手元のデータを持って行く。
`/ci` を開くと「パイプラインの整合性」だけ失敗するが、これは定義が参照する
データセットがまだ無いだけで、データを入れれば解消する。

1. 手元の `/backups` で「今すぐバックアップ」を取る
2. `%LOCALAPPDATA%\fdemoc\snapshots\<取得ID>` フォルダごと VM へ転送する
   ```bash
   scp -r "<取得ID>" ubuntu@<VMのIP>:/tmp/
   ```
3. コンテナのボリュームへ入れる
   ```bash
   docker cp /tmp/<取得ID> fdemoc-app-1:/data/snapshots/
   ```
4. ブラウザで `/backups` を開き、その世代を「復元」する

> 画面からのアップロード/ダウンロードは未実装。サーバ運用を続けるなら早めに欲しい機能。

### 6. オフサイトバックアップ

アプリは `/data/snapshots` に世代バックアップを自動で作るが、**同じディスク上にある**。
VM ごと失う事態に備えて、夜間に外へ送る。

```bash
# /etc/cron.daily/fdemoc-backup
docker run --rm -v fdemoc_fdemoc-data:/data -v /var/backups:/out alpine \
  tar czf /out/fdemoc-$(date +\%F).tar.gz -C /data .
# 続けて rclone なり scp なりで外部ストレージへ
```

## ビルドを GitHub Actions に逃がす（メモリの小さい VM の場合）

VM 上で `docker compose build` せず、GitHub Actions で ARM64 イメージを作って
GitHub Container Registry（プライベート無料）に置き、VM は `docker compose pull` するだけにする。
VM のメモリ制約を完全に回避できる。必要になったら `.github/workflows/` を足す。

## 運用上の注意

- コンテナは root で動く。単一テナント・Cloudflare Access の内側という前提での割り切り。
  SaaS 展開時は非 root 化とテナント分離が要る
- アプリ自体に認証は無い。**Cloudflare Access を外すと誰でも入れる**状態になる
- 3 名が同時に書き込んでも DuckDB は単一プロセス内で直列化されるので壊れないが、
  「同じ伝票を 2 人が同時に編集」の競合検出は無い（後勝ち）

# Citations

1. `docker-compose.yml` — サービス構成の実体
2. `Dockerfile` — git バイナリと `/data` ボリュームが必要な理由をコメントに記載
3. [データの永続化とバックアップ](/data-durability.md)
