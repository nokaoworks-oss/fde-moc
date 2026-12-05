---
type: playbook
title: VM と Cloudflare の立て方（基盤＋LINE 窓口）
description: 何も無い状態から、VM 1 台に基盤と LINE 窓口を並べ、Cloudflare Tunnel で公開するまでの手順。受信ポートを 1 つも開けない構成。
resource: /docs/deploy/index.md
tags: [deploy, vm, cloudflare, tunnel, access, oracle-cloud]
timestamp: 2026-12-05
---

# VM と Cloudflare の立て方

[引き継ぎメモ](/docs/handover.md) の 4（基盤のデプロイ）と 8（LINE 窓口）で
「VM に置く」「Cloudflare に足す」と書いてある部分の全文。
**Claude 側では実行できない** ―― VM への接続手段も、Cloudflare / Oracle の
ログインも持っていないため。コマンドはそのまま貼れる形にしてある。

## 出来上がる形

```
インターネット
   │  https://workspace.<ドメイン>   ← 基盤（職員）
   │  https://line.<ドメイン>        ← LINE 窓口（住民の webhook ＋ 職員画面）
   ▼
Cloudflare（TLS・Access）
   ▲ 外向き接続だけ（7844）
   │
┌──┴─────────────────────────────── VM 1 台 ────────┐
│  docker network: fde-moc_default                   │
│                                                     │
│   cloudflared ──▶ app:3000   （基盤）               │
│              └──▶ line:3000  （窓口）              │
│                      └── http://app:3000 で基盤を借りる │
│                                                     │
│  受信ポートは 22（SSH）だけ。3000/3100 は 127.0.0.1 限定 │
└─────────────────────────────────────────────────────┘
```

**受信ポートを増やさないのが要点。** cloudflared は VM から Cloudflare への
外向き接続なので、ポートスキャンに何も映らない。窓口は基盤と同じ Docker
ネットワークに入るので、**合言葉を乗せた呼び出しがインターネットに出ない**。

## 0. 先に決めること

| 決めるもの | 制約 |
|---|---|
| ドメイン | **Cloudflare のゾーンとして active**（full setup）であること。トンネルに公開ホスト名を足すと DNS が自動で作られる |
| ホスト名 | 基盤 `workspace.<ドメイン>` / 窓口 `line.<ドメイン>`。**要件マップと同じ親ドメインにする** |
| 作業空間 | 単体で使うなら未設定。要件マップと束ねるなら [要件マップとの統合](/docs/depsmind/index.md) |

**親ドメインを揃えないと職員がログインできない。** 基盤も窓口も Supabase が
発行した cookie をそのまま読む作りで（`../line-gateway/lib/auth.ts` の
`tokenFromRequest`）、別ドメインに置くと cookie が届かない。
症状は「画面は開くのに常にログインを求められる」「要件マップの一覧が常に空」。

## 1. VM を作る（Oracle Cloud）

**Oracle でなくてもよい。** cloudflared は VM からの外向き接続なので、常駐プロセスと
消えないディスクがある VM なら置き場は何でも変わらない（AWS EC2・Lightsail・さくら・
オンプレ）。**変わるのはこの 1 だけで、2〜7 はそのまま。** 置き換えの要点:

| | Oracle Always Free | AWS EC2 |
|---|---|---|
| 相当する shape | A1.Flex **2 OCPU / 12 GB**（Always Free 枠の上限） | **t4g**（Graviton＝arm64 なので Dockerfile の前提そのまま）。x86 でも動く |
| 費用 | 無料（期限なし） | 新規アカウントはクレジット制（$100＋最大$100 / 6 か月）で、**以後は有料** |
| 受信ポート | 22 のみ | 22 のみ。**SSM Session Manager を使えば 0 にできる**（AWS 側の利点） |
| 気をつける点 | **アイドル判定で回収されることがある**（下の「回収」） | 2 GB クラスでは `next build` が落ちる。小さく済ませるなら CI でイメージを作って VM は pull だけにする（`image.yml` は今 push しない） |

**Cloudflare の代わりにはならない** ―― あちらが受け持つのは DNS・TLS・外からの到達・
職員の入口の柵で、VM の話とは別の層（下の 4 と 6）。AWS だけで同じことをすると
ALB＋ACM＋Cognito になり、**443 を開けることになる**。

1. 手元で SSH 鍵を作る（**まだ無い**。`~/.ssh` が空）:

```powershell
ssh-keygen -t ed25519 -C "fdemoc-vm"
```

2. Oracle Cloud コンソール →［Compute］→［Instances］→［Create instance］

| 項目 | 選ぶもの | 理由 |
|---|---|---|
| Image | Ubuntu 24.04 LTS | Docker の対応表に載っている |
| Shape | **VM.Standard.A1.Flex** / **2 OCPU / 12 GB** | Always Free の上限（月 1,500 OCPU 時間・9,000 GB 時間 ＝ 常時 2 OCPU / 12 GB 相当）。ARM64 だが DuckDB も SheetJS も arm64 で動く（`Dockerfile` の前提） |
| Boot volume | 47〜50 GB | 最小 47 GB。無料枠は Block Volume 合計 200 GB |
| Networking | 既定の VCN・public subnet | 変更しない |
| SSH key | `~/.ssh/id_ed25519.pub` の中身を貼る | — |

**AMD の `VM.Standard.E2.1.Micro`（1 OCPU / 1 GB）は選ばない。**
Next.js のビルドがメモリ不足で落ちる（コンテナを VM 上でビルドするため）。
A1 の 12 GB なら基盤と窓口を並べてビルドしても足りる。

**Security List には何も足さない。** 既定で開いている 22 だけで足りる。
3000 を開けたくなるが、開けると「Access を通らない裏口」ができる。
画面を見たいときはポートではなくトンネルを使う（下の 3）。

> 「Out of host capacity」で作れないことがある（ARM の無料枠は空き待ち）。
> 別の可用性ドメインを試す（A1 は Chuncheon 以外のどの AD でも作れる）。
> Pay As You Go へ上げると取りやすくなり、**Always Free 枠の分は上げても無料のまま**
> （超えた分だけ課金）。公式もその案内を出している。

3. 接続:

```powershell
ssh ubuntu@<パブリック IP>
```

### 回収（無料で済ませるときの唯一の実害）

公式の文面はこう：**アイドルの Always Free インスタンスは回収されることがある。**
判定は 7 日間について、CPU 使用率の 95 パーセンタイルが 20% 未満・ネットワーク利用が
20% 未満・メモリ利用が 20% 未満（メモリは A1 のみ）**のすべてに当てはまるとき**。

**この窓口はその条件にそのまま当てはまる。** 住民の操作を待ち受けるだけのサーバは、
ほとんどの時間アイドルだから。無料で始めるのは正しい（モック・実証のため）が、
**住民に番号を案内する段階では「回収されたら窓口が黙って死ぬ」ことを前提にしない**。
取れる手は 2 つだけで、どちらも費用の判断:

- Pay As You Go に上げて、Always Free **でない** shape を使う（枠を超えた分だけ課金）
- 回収されても作り直せるようにしておく（`.env` を手元に控え、`docs/deploy/index.md` の
  2〜7 をもう一度流す。データは消える ―― ボリュームごと回収されるため）

**負荷を作ってアイドル判定を避ける、はやらない。** 条件を満たすために CPU を
20% 回し続けるのは、電気代を他人に払わせて枠を占有する行為で、
しかも「何のための負荷か」を誰も説明できないプロセスが本番に残る。

## 2. Docker を入れる（VM 上）

[Docker 公式の apt リポジトリ手順](https://docs.docker.com/engine/install/ubuntu/)
そのまま。`get.docker.com` のスクリプトは使わない（公式が「テスト・開発用途のみ」と書いている）。

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources <<'SRC'
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: noble
Components: stable
Architectures: arm64
Signed-By: /etc/apt/keyrings/docker.asc
SRC
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

最後の行を効かせるため **一度ログアウトして入り直す**。確認:

```bash
docker compose version
```

（Ubuntu 26.04 を選んだときは `Suites:` を `resolute` に、x86 の shape なら
`Architectures:` を `amd64` に。`$(. /etc/os-release && echo $UBUNTU_CODENAME)`
と `$(dpkg --print-architecture)` で埋めてもよい。）

## 3. 基盤を置く（VM 上）

```bash
git clone https://github.com/nokaoworks-oss/fde-moc.git
cd fde-moc
```

`.env` を作る（**このリポジトリに `.env.example` は無い**。中身は
[引き継ぎメモ 5](/docs/handover.md) が正）:

```bash
cat > .env <<'ENV'
SUPABASE_URL=https://xxxxxxxx.supabase.co
SUPABASE_ANON_KEY=...            # anon キー。service_role は絶対に置かない
FDEMOC_ALLOWED_PLANS=pro         # 未設定なら誰も入れない
DEPSMIND_SITE_URL=https://<ドメイン>
TUNNEL_TOKEN=                    # 4 で取る
FDEMOC_SERVICE_TOKEN=            # 5 で作る（窓口を置くときだけ）
FDEMOC_SERVICE_TENANT=           # 単体なら空のまま
ANTHROPIC_API_KEY=               # 空ならモックで動く
ENV
chmod 600 .env
```

`TUNNEL_TOKEN` が空のうちは `cloudflared` が上がらないので、まず基盤だけ:

```bash
docker compose up -d --build app
```

**ARM でのビルドは 5〜10 分かかる。** 確認は手元から（ポートを開けない）:

```powershell
ssh -L 3000:127.0.0.1:3000 ubuntu@<パブリック IP>
```

繋いだまま手元のブラウザで `http://localhost:3000`。
認証が有効なら「ログインが必要です」が出る ―― これが正しい（まだ Cloudflare
を通していないので、ログインは通らない）。

## 4. Cloudflare：トンネルを作って基盤を公開する

ダッシュボードの画面名は 2026 年に変わっている（旧「Zero Trust → Networks → Tunnels」、
旧「Public Hostname」）。現在の名前で書く。

1. **トンネルを作る** ―― Cloudflare ダッシュボード →［Networking］→［Tunnels］→
   ［Create a tunnel］→ `cloudflared` → 名前（例 `fdemoc-vm`）→［Create Tunnel］。

   次の画面に **インストールコマンドが出るが、実行しない。**
   cloudflared は compose のサービスとして動かすので、要るのは
   `--token` の後ろの文字列だけ。それを VM の `.env` の `TUNNEL_TOKEN=` に入れて:

```bash
docker compose up -d
docker compose logs -f tunnel   # Registered tunnel connection が 4 本出る
```

   ダッシュボードのトンネルが **Healthy** になる。ならないときは VM から
   Cloudflare の 7844 への外向き接続が塞がれている（Oracle の既定では通る）。

2. **公開ホスト名を足す** ―― そのトンネル →［Routes］タブ →［Add route］→
   ［Published application］

| 項目 | 値 |
|---|---|
| Subdomain | `workspace` |
| Domain | `<ドメイン>` |
| Service URL | `http://app:3000` |

   **`localhost` ではない。** cloudflared は別のコンテナなので、compose が
   サービス名に付けるエイリアス（`app`）で引く。ここを `localhost:3000` に
   すると 502 になる（cloudflared 自身の 3000 を見に行くため）。

   DNS レコードは Cloudflare が自動で作る（full setup のとき）。

3. **Access を掛ける** ―― ［Zero Trust］→［Access controls］→［Applications］→
   ［Create new application］→［Self-hosted and private］→［Add public hostname］
   → `workspace.<ドメイン>` → Access policies に **Allow**（例: Include /
   Emails ending in / `@<自組織>`）→［Create］。

   **アプリを先に作る順でなくてもよいが、作るまでは誰でも開ける。**
   公式も「Access アプリが無い状態の published application は全世界に公開」と
   書いている。ルートを足したらその日のうちにアプリを作る。

   Access は **deny by default**。ポリシーを 1 つも足さないと自分も入れない。

## 5. LINE 窓口を並べる（VM 上）

窓口は別リポジトリ・別サービス。**基盤の compose には足さない** ――
足すと基盤が「LINE 窓口」を知ることになる。借りる向きは用途特化 → 基盤の
一方向なので、**窓口が基盤のネットワークに入りにいく**（`../line-gateway/docker-compose.yml`）。

1. 合言葉を **VM の上で作る**（手元の値を本番に持っていかない）:

```bash
openssl rand -hex 32
```

2. 基盤の `.env` の `FDEMOC_SERVICE_TOKEN=` にその値を入れて入れ直す:

```bash
cd ~/fde-moc && docker compose up -d
```

   これを忘れると連携の口は全部 401 で、**窓口は 1 行も書けない**。

3. 窓口を clone する。コンテナは uid 1000 で動くので所有者を合わせる:

```bash
cd ~
git clone https://github.com/nokaoworks-oss/line-gateway.git
sudo chown -R 1000:1000 line-gateway
cd line-gateway
cp .env.example .env && chmod 600 .env
```

4. `.env` を埋める（`PLATFORM_TOKEN` は 1 で作った値）:

```
LINE_CHANNEL_SECRET=<チャネルシークレット>
LINE_CHANNEL_ACCESS_TOKEN=<長期アクセストークン>
PLATFORM_URL=http://app:3000
PLATFORM_TOKEN=<1 の値>
SUPABASE_URL=<基盤と同じ>
SUPABASE_ANON_KEY=<基盤と同じ anon キー>
LINE_ALLOWED_PLANS=pro
DEPSMIND_SITE_URL=https://<ドメイン>
PLATFORM_NETWORK=
```

   `DATA_DIR` / `DEFS_DIR` は compose が渡すので触らない。
   LINE の資格情報の取り方は [引き継ぎメモ 8](/docs/handover.md) の 1〜3。

5. 基盤のネットワーク名を確かめて起動する:

```bash
docker network ls          # fde-moc_default があるか
docker compose up -d --build
```

   名前が違えば（基盤を置いたディレクトリ名で決まる）`.env` の
   `PLATFORM_NETWORK=` に書く。

6. 公開ホスト名を足す ―― **同じトンネルに 2 本目のルート**（トンネルは 1 本でよい）:

| 項目 | 値 |
|---|---|
| Subdomain | `line` |
| Domain | `<ドメイン>` |
| Service URL | `http://line:3000` |

## 6. Cloudflare Access と Webhook の衝突（ここが一番こじれる）

`/api/line/webhook` に Access を掛けると **LINE は通れない**（コンソールの
［検証］が落ちる）。かといってホスト名ごと素通しにすると、職員の口
（`/api/line/broadcast` ＝ 一斉送信）が全世界に開く。

**Access アプリを 2 つ作る。** ポリシーにパスの条件は無いので、
パスの違いは**アプリを分ける**ことで表す（公式の Bypass の例もこの形）。

| # | Application | ポリシー |
|---|---|---|
| 1 | `line.<ドメイン>/api/line/webhook` | **Bypass** / Include / Everyone |
| 2 | `line.<ドメイン>` | **Allow** / Include / Emails ending in `@<自組織>` |

**効いているかは必ず叩いて確かめる**（重なったパスをどちらのアプリが拾うかは
公式が明文化していない）:

```bash
curl -i -X POST https://line.<ドメイン>/api/line/webhook
```

- `403` ＋ JSON が返る → **正しい**。窓口自身の署名検証で落ちている（＝素通しできている）
- Access のログイン画面（302 / HTML）が返る → Bypass が効いていない

職員画面のほうも確かめる ―― `https://line.<ドメイン>/line` を
別ブラウザ（未ログイン）で開いて **Access のログインが出る**こと。

**Bypass がどうしても効かないときの代案:** 窓口の Access アプリ（2）を消し、
窓口自身の認証に任せる。職員の口は入口で `SUPABASE_*` を使って判定している
（`../line-gateway/lib/api.ts` の `denyIfNotAllowed`）。
ただし **`SUPABASE_URL` / `SUPABASE_ANON_KEY` / `LINE_ALLOWED_PLANS` が
未設定だと素通しになる**（認証そのものが無い単体インストールとして動く）。
Access を外すなら、この 3 つが入っていることを先に確かめる:

```bash
docker compose exec line printenv | grep -E 'SUPABASE|ALLOWED'
```

## 7. 確認の順番

| 順 | 操作 | 期待 |
|---|---|---|
| 1 | `https://workspace.<ドメイン>` を未ログインで開く | Access のログイン |
| 2 | 許可した宛先でログイン | 基盤の「はじめに」 |
| 3 | サイドバーの「要件マップ」 | 一覧が出る（空なら **cookie ドメイン**を疑う） |
| 4 | `curl -i -X POST https://line.<ドメイン>/api/line/webhook` | `403`（Access のログインではない） |
| 5 | LINE コンソールの［検証］ | 成功 |
| 6 | 友だち追加 → 手続きを最後まで答える | 受付番号が返り、**基盤の**データセットに 1 行増える |

6 の前に、本番の基盤で**回答を書く入れ物**を作って
`../line-gateway/defs/surveys/*.json` の `dataset` を差し替える。
手元の id（`line_lz6rpb`）は手元の基盤にしか無い。

## 8. 運用の最低限

```bash
docker compose ps                  # 動いているか
docker compose logs -f app         # 基盤のログ
docker compose up -d --build       # 更新（git pull のあと）
docker compose down                # 止める（ボリュームは消えない）
```

- **データは Docker ボリューム**（`fdemoc-data` / `line-data`）。`down` では消えない。
  消えるのは `down -v`。打たない。
- DB のコピーに OS の `cp` を使わない（ロック中・WAL 未反映）。基盤の
  エクスポート（`COPY FROM DATABASE`）を使う。
- 画面を見るだけの用なら `ssh -L` で足りる。ポートは開けない。

## 関連

- [引き継ぎメモ](/docs/handover.md) — LINE の資格情報の取り方（8 の 1〜3）、cookie ドメイン
- [要件マップとの統合](/docs/depsmind/index.md) — 認証・作業空間
- [別サービス向けの口](/docs/service-api/index.md) — 窓口が基盤を借りる 4 本

# Citations

1. Cloudflare, "Create a tunnel (dashboard)" — https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/
2. Cloudflare, "Publish a self-hosted application to the Internet" — https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
3. Cloudflare, "Access policies"（Bypass はパス単位のアプリに付ける） — https://developers.cloudflare.com/cloudflare-one/access-controls/policies/
4. Docker, "Install Docker Engine on Ubuntu" — https://docs.docker.com/engine/install/ubuntu/
5. Oracle, "Always Free Resources"（A1 の枠・最小ブート 47 GB・アイドル回収の条件） — https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
