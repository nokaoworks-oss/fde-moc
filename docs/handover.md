---
type: checklist
title: 構築メモ（この 1 枚にまとめる）
description: 立ち上げるまでに人が実行する作業・公開先の立て方・製品版の土台。Claude 側では実行できない理由と、失敗したときの見分け方つき
resource: /docs/handover.md
tags: [handover, deploy, env, operations, access, aws]
timestamp: 2026-12-11
---

# 構築メモ

**構築に関するメモはこの 1 枚だけにする。** 分けると、次に見た人がどれを読めばよいか
分からなくなり、片方だけ古くなる。立ち上げが終われば丸ごと不要になる性質のものなので、
1 枚にしておけば捨てるのも簡単。

運用し続けるもの（[要件マップとの統合](/docs/depsmind/index.md)、
[別サービス向けの口](/docs/service-api/index.md)、[サンプルの出どころ](/docs/sample-data/index.md)、
[業務エージェント](/docs/agents/index.md)）は **ここに入れない** ―― 完成後も読むものと、
完成したら捨てるものを混ぜない。

## あなたが実行する作業

Claude 側で完結できなかったものだけを並べる。**なぜこちらでやらないのか**も書く
―― 理由が分からないと「やってもらえばいいのでは」と戻ってくるため。

| # | 作業 | 状態 | なぜこちらでやらないか |
|---|---|---|---|
| 1 | `profiles.tenant_id` の移行 SQL | **済** | — |
| 2 | コンテナのビルド確認 | **CI に委譲済** | Docker デーモンが起動していない。push したので `image.yml` が代行する |
| 3 | DepsMind のデプロイ | 未 | `wrangler` の認証が失効。ログインは対話的な資格情報の入力で、Claude が行ってはいけない操作 |
| 4 | FDE_moc のデプロイ | 未 | デプロイ先の VM への接続手段と Tunnel トークンを持っていない |
| 5 | 環境変数と cookie ドメイン | 未 | 秘密値を扱う操作 |
| 6 | DepsMind の `safe-next.ts` | 任意 | 別リポジトリかつオープンリダイレクトに直結する関数。判断を残した |
| 7 | 会計判断 3 件（税理士へ） | 未 | 業務判断。システムは「挙げるだけ」にしてある |
| 9 | アクセス権を本物の Supabase で通す | 未 | 代役の発行元では確かめられない部分（cookie 経路・プラン判定・`tenant_id` の実値）が残っている |

---

## 1. 済: `profiles.tenant_id`（記録のため残す）

[docs/depsmind/0011_workspace_tenant.sql](/docs/depsmind/0011_workspace_tenant.sql) を適用済み。
DepsMind の `supabase/migrations/` にも同じ内容を置いておくと、次に環境を作るとき迷わない。

## 2. CI に委譲済: コンテナのビルド確認

FDE_moc の 22 コミットを push したので、`.github/workflows/image.yml` が走る。
**Actions で緑を確認してから 4 に進む。** 確認している内容:

- イメージがビルドできる
- 起動して `/api/status` が応答する
- `git` が入っている（defs のブランチ分離に必須）
- DuckDB のネイティブが standalone から読める
- 初回起動で defs が永続ボリュームへ複製される

赤かったら、そのログをそのまま Claude に渡せば原因を追える。

## 3. DepsMind のデプロイ

```bash
wrangler login              # 対話的な認証
cd ~/Documents/Mindmap
git push origin main        # 968cf619（依存更新）が未 push
npm run cf:preview          # ← 飛ばさない。下記の理由
npm run cf:deploy
```

**`cf:preview` を飛ばさないこと。** このデプロイには
`@supabase/ssr` 0.10.3 → 0.12.7 という**認証ライブラリのメジャー更新**が含まれる。
cookie の形（名前 `sb-<ref>-auth-token` / `base64-` 接頭辞 / `.0 .1` の分割）が
0.12 でも変わっていないことはソースで確認したが、**実際のログイン往復は未検証**
（資格情報を扱えないため）。preview で一度ログインを通してから本番に出す。

壊れたときの見分け方: ログインしてもセッションが残らない、または
ログイン直後に `/login` へ戻される。その場合は `git revert 968cf619` で戻せる。

## 4. FDE_moc のデプロイ

**VM も Cloudflare も無い状態からなら、下の「VM と Cloudflare の立て方」**
―― VM の作成・Docker の導入・トンネルの作成・Access の掛け方・窓口の相乗りまで全文。
以下は **すでに VM とトンネルがある場合**の更新手順。

2 が緑であることを確認したうえで、VM で:

```bash
cd /path/to/fde-moc
git pull
docker compose up -d --build
```

`app` は `127.0.0.1:3000` にしか出ない。外部への出口は `cloudflared` の外向き接続だけなので、
VM の受信ポートは SSH 以外ひとつも開けなくてよい。画面を見たいときは
ポートを開けず `ssh -L 3000:127.0.0.1:3000 user@vm` でトンネルする。

**見本の定義は既定で同梱されない。** 社内のドッグフーディング用に会計・製造の見本を
入れたいときだけ:

```bash
docker compose build --build-arg WITH_SAMPLE_DEFS=true
```

## 5. 環境変数と cookie ドメイン

`docker-compose.yml` と同じ場所に `.env`:

```bash
SUPABASE_URL=https://xxxxxxxx.supabase.co
SUPABASE_ANON_KEY=...          # anon キー。service_role は絶対に置かない
FDEMOC_ALLOWED_PLANS=pro
DEPSMIND_SITE_URL=https://depsmind.app
TUNNEL_TOKEN=...               # Cloudflare で発行したトンネルトークン
ANTHROPIC_API_KEY=...          # 省略可（未設定ならモックで動く）
FDEMOC_SERVICE_TOKEN=...       # 別サービス（LINE 窓口）からの連携の合言葉。未設定なら全拒否
FDEMOC_SERVICE_TENANT=         # 連携の口が触る作業空間。単体なら未設定でよい
FDEMOC_PUBLIC_TENANT=          # 一般公開のダッシュボードを出す作業空間。単体なら未設定でよい
```

- `SUPABASE_URL` と `SUPABASE_ANON_KEY` の両方があると**認証が必ず有効になる**。
  切るフラグは無い（本番で立っていた事故を起こさないため）。
- `FDEMOC_ALLOWED_PLANS` 未設定だと**誰も入れない**。開けっ放しより入れないほうがまし、
  という向きに倒してある。

### 忘れると静かに壊れる 1 点

**Supabase の Auth で cookie ドメインを親（`.depsmind.app`）にする。**

```
depsmind.app            要件マップ
workspace.depsmind.app  この基盤（Cloudflare Tunnel の公開先）
```

忘れたときの症状: 画面は開くのに「要件マップ」の一覧が**常に空**。
`/api/requirements/maps` が 422「要件マップに接続できるログイン情報がありません」を返す
（認証 cookie が `workspace.` 側に届いていない）。

### 動作確認の順番

| # | やること | 期待する結果 |
|---|---|---|
| 1 | 未ログインで `workspace.depsmind.app` | 「ログインが必要です」＋「ログインへ」 |
| 2 | `depsmind.app` で Pro にログイン → 再度開く | 「はじめに」の画面 |
| 3 | Free アカウントで同じことをする | **「このプランでは利用できません」**（別の文面になること） |
| 4 | サイドバーの「要件マップ」 | 自分のマップが一覧に出る |
| 5 | マップを選んで「下書きを作る」 | 型・属性・課題が並ぶ |

**4 で失敗したら cookie ドメインを疑う。** ここが一番壊れやすい。

## 6. 任意: DepsMind の `safe-next.ts`

下の「ログイン後にワークスペースへ戻す」に全文がある。
**入れるまではログイン後に `/dashboard` に着くだけで、壊れはしない**ので後回しでよい。

呼び出し側 3 か所も必ず直す（絶対 URL が返るようになるため）:

- `app/auth/callback/route.ts` 49・57 行: `` `${origin}${next}` `` の連結
  → 絶対 URL だと `https://depsmind.apphttps://workspace...` になる
- `app/login/page.tsx` 77 行: `router.push` は外部 URL を扱えない

環境変数 `NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS=workspace.depsmind.app` が必要。
未設定なら外部は一切通らない（**設定を忘れても危険側に倒れない**）。

確認項目 6 つは手順書の末尾にある。特に
`?next=https://evil-depsmind.app` が弾かれること（部分一致で通ると似せたドメインが素通りする）。

## 7. 会計判断 3 件（税理士へ）

検証ルールが挙げているもの。**システムは自動で直さない** ―― 辻褄を合わせにいくと、
その結果を誰も検証しなくなるため。判断したら値を直すか、ルールの対象外にする。

| ルール | 内容 |
|---|---|
| `acct_debit_negative` | 借方の科目で残高が貸方に立っている（立替金など）。科目の選び方が実態と合っているか |
| `acct_deferred_asset` | 繰延資産（創立費・開業費）に残高がある。今期の償却が必要か |
| `acct_prepaid_multiyear` | 摘要に期間が書かれた前払費用。複数年にまたがる場合、当期分と翌期以降分の按分が必要か |

## 8. LINE 窓口のチャネルを作る

住民向けの LINE 窓口（アンケート・予約・一斉送信）を動かすのに必要。
コードとテストは入っているが、**実機の往復だけは資格情報が無いと確かめられない**。

**窓口は別のサービスになった**（`../line-gateway`）。この基盤は回答の保存先として
API（`app/api/service/`）で借りられるだけで、Webhook は向こうが受ける。

**先に公開先を立てる。** Webhook URL の［検証］は、窓口が公開先で動いていないと
成功しない（下の「公開先の立て方」）。

1. **LINE 公式アカウントを作る**（[LINE公式アカウント](https://www.linebiz.com/jp/entry/)）。
   ビジネス ID の登録から始まる。ここで決めるアカウント名が住民に見える名前。

   **Messaging API チャネルを LINE Developers コンソールから直接作ることはできない**
   （2024-09-04 に廃止）。公式アカウントを作り、そこで Messaging API を有効にすると
   チャネルができる、という順番になった。

2. **LINE Official Account Manager** →［設定］→［Messaging API］→
   **Messaging API を利用する**。開発者情報（名前・メール）とプロバイダーを聞かれる。

   **プロバイダーの選択は後から変えられない**（Messaging API との連携解除もできない）。
   要件マップ側のチャネルと束ねるつもりがあるなら、ここで同じプロバイダーにする。
   プロバイダーが違うと、同じ人でも別の利用者 ID が割り当てられる。

3. **LINE Developers コンソール**でそのチャネルを開き、
   - ［チャネル基本設定］→ **チャネルシークレット**
   - ［Messaging API設定］→ **チャネルアクセストークン（長期）** を発行

   LINE の推奨は有効期間付き（v2.1）だが、**こちらは長期を使う** ――
   窓口はトークンを環境変数で静的に持つ作りで、更新の仕組みを持たない。
   v2.1 にするなら先に更新を実装する（黙って期限切れで止まるほうが悪い）。

   ［セキュリティ設定］の **IP 制限は使わない**。あれは API を呼ぶ側の制限で、
   Webhook の送信元を絞るものではない（LINE は送信元 IP を公表していない）。
   窓口の関門は署名検証だけ、で正しい。

4. **line-gateway** の `.env` に足して再起動

```
LINE_CHANNEL_SECRET=<チャネルシークレット>
LINE_CHANNEL_ACCESS_TOKEN=<長期アクセストークン>
PLATFORM_URL=http://app:3000          # 同じ compose なら内側で届く（外へ出さない）
PLATFORM_TOKEN=<下の合言葉と同じ値>
```

5. **FDE_moc** 側に合言葉を置く（これが無いと窓口は 1 行も書けない）

```
FDEMOC_SERVICE_TOKEN=<十分に長いランダム文字列>
FDEMOC_SERVICE_TENANT=<作業空間 id。単体なら未設定でよい>
```

**手元（このマシン）は済んでいる。** 両方の `.env.local` に同じ合言葉を入れてある
（64 桁の乱数。`.env*` は両リポジトリで Git の対象外なので、**公開先では作り直す** ――
手元の値を本番に持っていかない）。残っているのは 1〜3 と 6〜7、つまり LINE 側の操作だけ。

6. Developers コンソールに戻って ［Messaging API設定］→
   - **Webhook URL** に `https://<line-gateway の公開ホスト>/api/line/webhook`
   - ［検証］→ 成功（失敗するなら下の「公開先の立て方」の 4 を疑う）
   - **Webhookの利用** をオン
7. **LINE Official Account Manager** で **応答メッセージをオフ**
   （既定でオンなので、忘れると自動応答が窓口の返信と二重になる）。
   あいさつメッセージは任意 ―― 窓口は友だち追加時に手続きの一覧を返す。

`LINE_CHANNEL_SECRET` が未設定なら **Webhook はすべて 403**、
`FDEMOC_SERVICE_TOKEN` が未設定なら **連携の口はすべて 401**
（どちらも設定を忘れたときに危険側へ倒れない）。

### 公開先の立て方

**基盤と同じ VM に 2 つめのサービスとして置く。** 窓口は基盤に API で繋ぐので、
同じ Docker ネットワークに入れれば `PLATFORM_URL=http://app:3000` で済み、
**合言葉がインターネットに出ない**。受信ポートも増えない（トンネルは外向き接続）。
TLS は Cloudflare のものなので、LINE の「自己署名は不可」も満たす。

1. VM に clone して、所有者をコンテナの実行ユーザー（uid 1000）に合わせる:

```bash
git clone https://github.com/nokaoworks-oss/line-gateway.git
sudo chown -R 1000:1000 line-gateway
cp line-gateway/.env.example line-gateway/.env   # 値を埋める
```

2. **窓口側の `docker-compose.yml` を使う**（基盤の compose には書き足さない ――
   書き足すと基盤が「LINE 窓口」を知っていることになる。借りる向きは一方向）。
   窓口が **基盤のネットワークに入りにいく**ので、基盤側の変更は要らない:

```bash
cd line-gateway
docker network ls            # 基盤のネットワーク名を確かめる（既定 fde-moc_default）
docker compose up -d --build # 違っていれば .env に PLATFORM_NETWORK=... を書く
```

   `.env` の `PLATFORM_URL` は **`http://app:3000`**。同じネットワークなので
   合言葉を乗せた呼び出しがインターネットに出ない。

3. **基盤の `.env` に `FDEMOC_SERVICE_TOKEN` を足して基盤を入れ直す**
   （compose は既に `app` へ渡す）。未設定なら連携の口は全部 401 で、窓口は 1 行も書けない。
4. Cloudflare →［Networking］→［Tunnels］→ 既存のトンネル →［Routes］→
   ［Add route］→［Published application］（例 `line.<ドメイン>` → `http://line:3000`）。
   **［Access］を Webhook に掛けない** ―― `/api/line/webhook` に認証を掛けると
   LINE は通れず、［検証］が落ちる。ポリシーにパスの条件は無いので、
   **Access アプリを 2 つに分けて**表す ―― `line.<ドメイン>/api/line/webhook` に
   Bypass（Everyone）、`line.<ドメイン>` に Allow（職員）。
   重なったパスをどちらが拾うかは公式が明文化していないので、**下の 5 で必ず叩いて
   確かめる**。効かないときの代案は、下の「VM と Cloudflare の立て方」の 6。
5. 署名なしで叩いて **403 が返ることを確かめる**（200 なら関門が外れている）:

```bash
curl -i -X POST https://line.<ドメイン>/api/line/webhook   # → 403 invalid signature
```

   基盤に届いているかは窓口の画面（`/line` の検証）で見る。
   繋がらないときも「見れなかった」として 1 件返るので、0 件＝問題なしと読める。

6. 本番の基盤で**回答を書く入れ物を作り**、`defs/surveys/*.json` の `dataset` を
   その id に差し替える。手元の id（`line_lz6rpb`）は手元の基盤にしか無い。

### 動かすまでにもう 1 つ要るもの

アンケートは**回答を書く入れ物**（取込元データセット）が先に無いと受け付けられない。
列は `defs/surveys/*.json` の `idColumn` / `userColumn` / `answeredAtColumn` と
各質問の `column` に対応するものが必要。足りなければ **窓口側の画面**が
具体的な列名で止める（基盤の `/ci` からは外した ―― 基盤は窓口を知らない）。

**手元には 1 本置いてある。** 入れ物「通報受付（LINE窓口）」（列だけ・行は 0）と、
`../line-gateway/defs/surveys/tsuho.json`（通報）・`defs/broadcasts/tsuho_all.json`。
ただし**入れ物の id は このインストールにしかない**ので、公開先では入れ物を作り直して
宣言の `dataset` を差し替える。

定義の書き方・例の JSON は `../line-gateway/docs/playbook.md`。
連携の口の仕様は [別サービス向けの口](/docs/service-api/index.md)。

### 確認の順番

| 順 | 操作 | 期待 |
|---|---|---|
| 1 | LINE コンソールの「検証」ボタン | 成功（署名が通る） |
| 2 | 友だち追加 | 手続きの一覧が返る |
| 3 | 手続きの名前を送る | 1 問目が返る |
| 4 | 最後まで答える | 受付番号が返り、**FDE_moc の**データセットに 1 行増える |
| 5 | 同じ枠で 2 人目が予約 | 「先に埋まりました」でその質問だけ聞き直される |

---

---

## 9. アクセス権を本物の Supabase で通す

所属・業務・付与（`lib/accounts/scope.ts`）は **発行元の代役を立てて通し確認済み**。
一般ユーザーで 401／403／型の関門／行の関門／書き出し／横断検索／業務アプリ／ナビ
まで確かめてある。だから残っているのは **代役では確かめられない部分だけ**。

### 代役では確かめられなかったもの

| 何 | なぜ確かめられないか |
|---|---|
| cookie 経路での本人確認 | 代役には `Authorization: Bearer` で名乗った。実運用は Supabase が置く `sb-*-auth-token` cookie（分割チャンクの連結を含む）を読む経路 |
| プラン判定 | 代役は常に `plan: "pro"` を返した。実際の `profiles.plan` の値とは突き合わせていない |
| `tenant_id` の実値 | 代役は `local` を返した（手元と同じ作業空間を見るため）。実際の作業空間 id で物理パスが分かれる経路は通っていない |
| 管理者の最初の 1 人 | 名簿が空のとき最初に入った人が管理者になる（`decideRole` の bootstrap）。**本番では、意図した人が最初に入ること** |

### 確認の順番（5 の表の続きとして）

| # | やること | 期待する結果 |
|---|---|---|
| 6 | 管理者で `/access` を開く | 「点検」に「どの業務にも入っていない」型が並ぶ（まだ何も配っていないので全部） |
| 7 | 業務を 1 つ作り、型と業務アプリを入れる | 点検からその型が消える |
| 8 | 所属を作り、2 人目を名簿に足して所属に入れ、画面と業務を配る | — |
| 9 | 2 人目でログインする | サイドバーに**配った画面だけ**が出る。ホームの図は残るが、配っていないカードは押せない（鍵） |
| 10 | 2 人目で、配っていない型の一覧・書き出し・横断検索 | **403**（空の一覧ではないこと） |
| 11 | 業務に行の条件を足して、2 人目で一覧を開く | 条件に当たる行だけ。ダッシュボードの件数も同じ数に減る |
| 12 | 2 人目で `/dashboard/print?id=<配っていないアプリ>` | 「表示する権限がありません」（500 ではないこと） |

**10 で空の一覧が返ったら止める。** 「データが無い」と「見せてもらえない」が
区別できない状態になっている ―― 配り忘れにも権限の穴にも気づけなくなる。

### 本番で最初にやること

1. **自分を最初に入れる**（名簿が空なので管理者になる）。先に他人が入ると、その人が管理者になる。
2. `/access` の「点検」を**空にするか、残す理由を決める**。どの業務にも入っていない型は
   管理者以外の誰にも見えない ―― 意図して見せないのか、入れ忘れなのかを人が決める。
3. 業務アプリの「アプリ越しに出る」警告を見る。業務アプリは**アプリ単位**で配るので、
   表ウィジェットは配っていない型の行もそのまま出す（「件数だけ見せる」を書けるようにした
   意図的な穴）。出したくなければ、その型も業務に入れるか集計ウィジェットに替える。

### 一般公開のダッシュボード

アカウントを持たない人（幹部層・関係機関・住民）に、業務アプリを**リンクだけで**
見せられる。管理者が `/access` の「一般公開」で 1 本ずつ公開する。

- 公開先は `FDEMOC_PUBLIC_TENANT` の作業空間だけ。**要求の本文からは決めない**
  （`FDEMOC_SERVICE_TENANT` と同じ理由）。違う作業空間で公開しても誰も開けないので、
  画面に「この作業空間は公開を受け持っていません」と出る
- URL は `https://<公開先>/d/<64 桁の鍵>`。一覧は作らず、検索エンジンにも載せない
  （`X-Robots-Tag` と `<meta name="robots">` の両方）
- **出るのは集計だけ。** 表と入力欄は口の側で落とす
- 公開を止めると鍵の行ごと消えるので、配ったリンクはその場で効かなくなる

#### 公開する前に確かめること

1. 公開ボタンの上に「出る / 出ない」と、まとまりの数・最小件数が出る。**必ず読む。**
2. 「1 件だけのまとまり」があると警告が出る。**機械では伏せない** ―― 死者数のように
   小さくても公表すべき数があるし、逆に 5 件でも特定される場合がある。公表してよい数か
   どうかは人が決める。
3. 画面に出ていた件数と、実行時の件数が食い違うと **止まる**（409）。画面を開いたあとに
   定義が変わって、見たより多くが世に出るのを防ぐ。

**公開は止められるが、見られたものは戻せない。** 止める操作は復旧ではない。

#### 公開が腐る経路

公開を止めなくても、**アプリのほうを消すと公開は腐る**。鍵の行は残るので、
同じ機械キーでアプリを作り直すと、誰も公開を承認していない中身がそのリンクから出る。
そこで:

- 指しているアプリが無ければ、公開ページは **404**（空のページを出さない）
- アクセス管理の点検と CI が「一般公開しているアプリ『○○』が、もう存在しない」と挙げる
  （業務が 1 つも無い作業空間でも挙げる ―― 公開は業務の設定と関係ない）

**名指ししたアプリが無いとき、先頭のアプリに落とさない**（`computeDashboard` は `null` を返す）。
以前は落としていたので、公開前のプレビューが「公開する相手とは別のアプリ」を見せ、
件数の照合もその別アプリで数えていた。

### 業務ごとのデータ来歴

来歴の全体図（`/lineage`）は raw のデータセット名・**列名**・行数をそのまま出すので、
`data:raw` を持つ人にしか出せない。一方で業務担当者も「この数字はどこから来たか」は要る。

そこで **来歴ファイル**（`defs/lineage/*.json`）を挟む。

1. `data:raw` を持つ人が `/lineage` で全体図から必要なノードを選び、名前を付けて保存する
2. 管理者が `/access` の業務に「見られるデータ来歴ファイル」として配る
3. 業務担当者が `/lineage` を開くと、**配られたファイルだけ**が並ぶ

絞り込みは `/api/lineage/view` が **サーバ側で** 行う。全体図を返して画面で隠すと、
通信をのぞけば全部見える。配ったファイルでも **列名と行数は落とす**
（`lib/lineage/share.ts`）―― 列名だけでも「氏名」「口座番号」のように、
何を持っている表なのかが分かる。図の形・更新の新しさ・ビルドの成否・issue は残る。

来歴ファイルを作れるのは `data:raw` を持つ人だけ（`/api/lineage/views`）。
もう無いファイルを業務が指していたら、アクセス管理の点検と CI が挙げる。

### まだ作っていないもの（決めてから足す）

- **列を絞った共有用オントロジー。** 列単位の関門は作っていない（全経路で効いているか
  目視できないため）。代わりに **パイプラインで必要な列だけの型を作って配る**方針にした。
  被災者台帳の 22 項目のうち、他業務に渡すのは基本4情報・支援実績・ステータス・
  現在の避難先あたり、という整理までで止まっている。実際に型を作るときは
  `output.materializeInto` を宣言すること（派生なので上流が変われば古くなる）。
- **引き算の付与。** 「この所属からはこの型だけ外す」は作っていない。足し算だけなら
  「なぜ見えるのか」は付与を 1 つ見つければ答えられるが、引き算が混じると全部を
  突き合わせないと答えられなくなる。必要になったら、その代償を承知のうえで。

## 触らないでほしいもの（理由つき）

あとから「最新にしておこう」「原則どおりに直そう」とやると壊れる箇所。

### TypeScript を 7 にしない

`typescript-eslint` の最新（8.72.0）が `typescript: ">=4.8.4 <6.1.0"` と宣言しており、
**7 に対応した版が存在しない**。入れると `npm run lint` が
「typescript-eslint does not support TS 7.0」で落ちる。
いまは対応範囲内の最新 **6.0.3**。`typescript-eslint` が 7 を見るようになったら上げる。

### Stripe のメジャーを上げない（22 → 23、stripe-js 9 → 10）

22 に脆弱性の勧告は無く、更新の利得が無い。一方で
`app/api/stripe/webhook/route.ts:34` が `current_period_end` を
**`as unknown as {...}` のキャストで読んでいる**。SDK のメジャーは既定の API 版を上げ、
新しい API 版ではこのフィールドが `subscription.items.data[]` 側へ移っている。
つまり契約期限が `null` で保存されうるのに、**キャストなので型検査もビルドも警告しない**。
上げるなら決済の実地確認とセットで。

### `allowPlans` を defs に移さない

この規約の唯一の例外。defs は作業空間ごとに持ち、**その作業空間の人が画面から編集できる**。
`allowPlans` を defs に置くと利用者が自分に権限を与えられる。
よって `FDEMOC_ALLOWED_PLANS`（環境変数）に置いてある。

### `next` / `react` の正確な固定を `^` に戻さない

AGENTS.md が「この Next は破壊的変更を含む」と警告しているとおり、
この 2 つが `npm update` で勝手に動いてよいものではない。

---

## 知っておくと迷わないこと

### `npm run build` のあとに `npm run dev` が壊れる

`.next` に本番ビルドと dev が同居すると、**アプリコードは走るのに 404 を返す**
（このセッションで 3 回踏んだ。`/api/requirements/*` だけが 404 になる形で出た）。
アプリの欠陥ではない。

```bash
rm -rf .next
```

### DepsMind の lint エラー 1 件は既存

`components/settings/SettingsClient.tsx:45`（effect 内の setState）。
依存更新の前から赤く、今回の変更とは無関係。直すかどうかは別の判断。

### 残っている脆弱性は開発用ツールだけ

`npm audit --omit=dev` は **0 件**（2026-11-24 時点）。残る 15 件（moderate 14・high 1）は
lint と shadcn CLI の依存で、実行時ツリーにも `standalone`（コンテナに入るもの）にも入らない。

high の 1 件は `shadcn` → `@modelcontextprotocol/sdk` → `express` → `body-parser` で、
配布物には含まれない。`npm audit fix --force` は使わないこと ――
`shadcn` を壊してまで直す対象ではない。

### Next.js は脆弱性が出たらビルドが止まる

`next.config.ts` の `experimental.agentUpgrade: "security"` を入れてある。
公表された脆弱性の影響を受けるバージョンのままだと、**ビルドが 1 度止まって知らせる**
（同じコマンドをもう一度実行すれば続行はできる）。黙って古いまま出荷しないための仕掛け。

直すときは **同じメジャー内なら codemod は不要**で、版を指定して入れ直すだけ:

```
npm install next@<版> eslint-config-next@<版> --save-exact
```

`--save-exact` を必ず付ける（`^` に戻さない理由は下の「触らないでほしいもの」を参照）。

### `xlsx` は npm ではなく SheetJS の配布元から入っている

```json
"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"
```

npm 側は 0.18.5 で止まっており（SheetJS が npm 配布を放棄）プロトタイプ汚染と ReDoS が残る。
lock に整合性ハッシュが載るので `npm ci` がバイト列を検証するが、
**ビルド時に `cdn.sheetjs.com` へ到達できる必要がある** ―― ここが切れるとイメージのビルドが止まる。
切り離したいときは tarball をリポジトリに同梱して相対パスで入れる（更新が手作業になる）。

---

## 販売を始める直前に戻ってくること

いまは「自分だけが使う」前提で後回しにしている。

### プランで統合版と DepsMind 単体を区別できない

DepsMind の `PlanId` は `"free" | "pro"` の 2 つだけで、Stripe Webhook もこの 2 値しか書かない。
法人プランは Stripe を通さず手動で `plan='pro'` を付与する運用なので、
**¥500/月の個人 Pro と ¥10,000/月のビジネス契約が区別できない**。
いまの `FDEMOC_ALLOWED_PLANS=pro` は、DepsMind 単体を買った人全員にワークスペースを開放する。

推奨は `profiles` に `workspace` 列を足して、プラン（課金の階段）と権限（何が使えるか）を
直交させること。`PlanId` を増やすと `canExport` / `aiLimitFor` など既存の全分岐に波及する。

### 席数を機械で止めていない

同じ `tenant_id` を何人に付けても止まらない。契約（5席・20席）は書面上の約束のまま。
管理画面に「いま何席使っているか」だけ出すのを推奨（6 人目が入社した瞬間に業務が止まるより、
契約者が自分で気づける形のほうがよい）。

### 契約時の席の割り当て

```sql
update public.profiles set tenant_id = 'acme'
where id in ('...', '...');
```

- 未設定なら利用者 id がそのまま作業空間になる（1人1空間）
- 値は英数・`_`・`-` のみ、64 文字まで（ディレクトリ名になるため）
- あとから変えると**別の作業空間に移る＝前のデータが見えなくなる**（消えはしない）
- 利用者自身は書き換えられない（`profiles` の UPDATE は `display_name` だけに絞られている）

---

## VM と Cloudflare の立て方（4 と 8 の全文）

[引き継ぎメモ](/docs/handover.md) の 4（基盤のデプロイ）と 8（LINE 窓口）で
「VM に置く」「Cloudflare に足す」と書いてある部分の全文。
**Claude 側では実行できない** ―― VM への接続手段も、Cloudflare / Oracle の
ログインも持っていないため。コマンドはそのまま貼れる形にしてある。

### 出来上がる形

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

### 0. 先に決めること

| 決めるもの | 制約 |
|---|---|
| ドメイン | **Cloudflare のゾーンとして active**（full setup）であること。トンネルに公開ホスト名を足すと DNS が自動で作られる |
| ホスト名 | 基盤 `workspace.<ドメイン>` / 窓口 `line.<ドメイン>`。**要件マップと同じ親ドメインにする** |
| 作業空間 | 単体で使うなら未設定。要件マップと束ねるなら [要件マップとの統合](/docs/depsmind/index.md) |

**親ドメインを揃えないと職員がログインできない。** 基盤も窓口も Supabase が
発行した cookie をそのまま読む作りで（`../line-gateway/lib/auth.ts` の
`tokenFromRequest`）、別ドメインに置くと cookie が届かない。
症状は「画面は開くのに常にログインを求められる」「要件マップの一覧が常に空」。

### 1. VM を作る（Oracle Cloud）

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

#### 回収（無料で済ませるときの唯一の実害）

公式の文面はこう：**アイドルの Always Free インスタンスは回収されることがある。**
判定は 7 日間について、CPU 使用率の 95 パーセンタイルが 20% 未満・ネットワーク利用が
20% 未満・メモリ利用が 20% 未満（メモリは A1 のみ）**のすべてに当てはまるとき**。

**この窓口はその条件にそのまま当てはまる。** 住民の操作を待ち受けるだけのサーバは、
ほとんどの時間アイドルだから。無料で始めるのは正しい（モック・実証のため）が、
**住民に番号を案内する段階では「回収されたら窓口が黙って死ぬ」ことを前提にしない**。
取れる手は 2 つだけで、どちらも費用の判断:

- Pay As You Go に上げて、Always Free **でない** shape を使う（枠を超えた分だけ課金）
- 回収されても作り直せるようにしておく（`.env` を手元に控え、この節の
  2〜7 をもう一度流す。データは消える ―― ボリュームごと回収されるため）

**負荷を作ってアイドル判定を避ける、はやらない。** 条件を満たすために CPU を
20% 回し続けるのは、電気代を他人に払わせて枠を占有する行為で、
しかも「何のための負荷か」を誰も説明できないプロセスが本番に残る。

### 2. Docker を入れる（VM 上）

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

### 3. 基盤を置く（VM 上）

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

### 4. Cloudflare：トンネルを作って基盤を公開する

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

### 5. LINE 窓口を並べる（VM 上）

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

### 6. Cloudflare Access と Webhook の衝突（ここが一番こじれる）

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

### 7. 確認の順番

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

### 8. 運用の最低限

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

### 関連

- [引き継ぎメモ](/docs/handover.md) — LINE の資格情報の取り方（8 の 1〜3）、cookie ドメイン
- [要件マップとの統合](/docs/depsmind/index.md) — 認証・作業空間
- [別サービス向けの口](/docs/service-api/index.md) — 窓口が基盤を借りる 4 本

## Citations

1. Cloudflare, "Create a tunnel (dashboard)" — https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/
2. Cloudflare, "Publish a self-hosted application to the Internet" — https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
3. Cloudflare, "Access policies"（Bypass はパス単位のアプリに付ける） — https://developers.cloudflare.com/cloudflare-one/access-controls/policies/
4. Docker, "Install Docker Engine on Ubuntu" — https://docs.docker.com/engine/install/ubuntu/
5. Oracle, "Always Free Resources"（A1 の枠・最小ブート 47 GB・アイドル回収の条件） — https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

---

## AWS 上のクラウドサービスとして出すための土台（設計）

### 前提

- **最終形は AWS 上のマルチテナント SaaS**。Oracle Always Free への設置は取りやめ、最初から AWS。
- この文書は **設計だけ**。コードは変えていない。
- 対象は「**後から変えると高くつくもの**」に絞る。機能追加（Foundry の Agent・ストリーム等）は含めない。

### いちばん重要なこと: 結合はすでに狭い

土台の入れ替えが高くつくかどうかは、**何か所が直に触っているか**で決まる。数えた結果:

| 触っているもの | ファイル数 | 場所 |
|---|---|---|
| Git | **1** | `lib/branches/git.ts` |
| DuckDB | 4 | `lib/branches/store.ts`, `lib/ontology/store.ts`, `lib/storage/paths.ts`, `lib/storage/snapshot.ts` |
| 物理パス（`storage/paths`） | 6 | 上記＋`lib/tenants/context.ts`, `lib/tenants/known.ts`, `lib/branches/git.ts`, `app/api/backups/route.ts` |
| ビルドの起動 | 2 | `app/api/builds/route.ts`, `app/api/schedules/[id]/run/route.ts` |

**「層を越えない」「server専用モジュールを限定する」という既存の規約が、そのまま効いている。**
前回「1 と 4 は後から変えるのが一番高くつく」と書いたが、surface はこの程度で、
作り直しではなく **口（port）を 4 つ入れる** 話に収まる。

ただし、放っておくと surface は増える。**増える前のいまが安い。**

### 成り立たなくなる前提

#### 1. DuckDB のファイルを共有ストレージに置けない

DuckDB は埋め込み・単一書き手のエンジンで、1 つのファイルをプロセスが掴む。
アプリを 2 台に増やした瞬間に、同じテナントのファイルを 2 プロセスが開く。
EFS のようなネットワーク FS 上ではファイルロックの挙動が信頼できない（**要検証**。
採用前に実機で確かめること ―― ここを「たぶん動く」で通すと、壊れ方が
「たまにデータが消える」になる）。

→ **テナント分離を物理パスだけで行う方式は、1 台構成でしか成立しない。**

#### 2. 「VM 上のデータは失われてよい」が無効になる

この割り切りは Oracle Always Free のアイドル回収を受け入れるための判断だった。
**Oracle をやめた時点で前提が消える。** 製品版で預かるのは顧客のデータなので、
失ってよいものではない。「バックアップは不要」も同じ理由で見直しが要る。

→ これは設計というより**方針の再判断**。ここだけは決めていただきたい（最後に質問）。

#### 3. 秘匿値・プラン・テナントを「1 本の環境変数」で表せない

環境変数はプロセス単位なので、テナントごとに違う値を持てない。
該当するのは `valueFrom`（接続の認証）、`FDEMOC_SERVICE_TOKEN`、
`FDEMOC_SERVICE_TENANT`、`FDEMOC_ALLOWED_PLANS`。

**ただし規約の意図はすべて保てる。** 変わるのは置き場所だけ（下記）。

#### 4. ビルドがリクエストの中で走る

`runBuild` は Route Handler の中で `await` されている（2 か所）。
ECS でタスクを複数置き、デプロイで入れ替える構成だと、長いビルドが
**デプロイのたびに途中で切れる**。スケジュールにも、走らせる主体が要る。

### 入れる口（ports）

4 つとも「いまの実装を 1 つ目のアダプタにする」形にする。手元で動く単体インストールは
そのまま残り、AWS 用のアダプタを足す。

#### 口 1: 置き場（テナント × データ）

- **いま**: `lib/storage/paths.ts` が物理パスを返す。
- **変える**: パスではなく**ハンドル**を返す口にする。呼び出し側は「どこにあるか」を知らない。
- **アダプタ**: 手元＝ローカル FS ＋ DuckDB ファイル / AWS＝Aurora（持ち主）＋ S3（列データ）。
- **規約との整合**: 「呼び出し側にテナントを配らない」は**保てる**。
  テナントを知るのはこの口だけで、業務ロジックは今までどおり知らない。
  むしろ、いま `currentTenant()` が暗黙に効いている範囲を口の中に閉じ込めるほうが、
  認可の境界がはっきりする。

#### 口 2: defs の版管理

- **いま**: Git を触るのは `lib/branches/git.ts` だけ。
  ただし `lib/defs/loader.ts` は `defsDir()` で場所だけもらって、**読み書きは生の `fs`**。
- **変える**: Git 固有なのは **branch / diff / merge / history の 4 操作**だけ。
  defs の中身は Zod 検証済みの JSON で、ここは何も変えなくてよい（**既に正しい**）。
- **先にやること**: `loader.ts` の生 `fs` を口の側へ寄せる。
  これをしないと置き場を知る口が 2 つに割れ、片方だけ差し替えて静かに壊れる。
- **アダプタ**: 手元＝Git worktree / AWS＝版付きの行（Postgres）。
  共有ストレージ上で Git を動かす案は採らない ―― ロックで壊れる側に賭けることになる。

#### 口 3: 秘匿値

- **いま**: `resolveHeaders(headers, env = process.env)` が既に差し替え口になっている（第 2 引数）。
- **変える**: 名前空間を**テナントで前置き**する（`/<tenant>/<name>`）。
  前置きは**口の中で付ける** ―― 要求の本文から取らない。
  これは `FDEMOC_SERVICE_TENANT` を本文から決めない規約と同じ理由で、
  相手が名乗った値で置き場所を選ばせないため。
- **アダプタ**: 手元＝環境変数 / AWS＝Secrets Manager。
- **安い。** 最後でよい。

#### 口 4: ビルドの実行

- **変える**: `runBuild` は**純粋なまま**（今の形でよい）。変えるのは**呼び出し方**で、
  「その場で走らせる」から「積む」へ。ワーカーが拾って走らせる。
- **良い知らせ**: ビルドの状態は既に DB にあり（`lib/builds/store.ts`、`schedule_runs`）、
  画面は状態を読んでいるだけなので、**画面は変えなくてよい**。
- **ついでに解決する**: スケジュールに「時計」を持てるようになる。
  いまは「今すぐ実行」しかない（常駐の時計を置かない判断をしたため）。

### 規約のうち、意図は保つが置き場所が変わるもの

| 規約 | いま | 製品版 | 不変の意図 |
|---|---|---|---|
| `FDEMOC_SERVICE_TENANT` | 環境変数 | **合言葉がテナントを運ぶ**（トークン→テナントはサーバ側に持つ） | 要求の本文から決めない |
| `FDEMOC_ALLOWED_PLANS` | 環境変数 | コントロールプレーン（テナントに書き込み経路が無い場所） | **入ってよいかを判定するものを、入る側が書き換えられてはいけない**。defs には置かない |
| 認証 | Supabase に委譲 | **Supabase のまま**。Cognito に替える理由が無い | 認証を切るフラグは作らない |
| 既定は「うるさく壊れる」側 | 未設定なら全拒否 | 同じ | 静かな失敗より、うるさい失敗 |

### AWS の選定（決め）

| 役割 | 使うもの | 理由 |
|---|---|---|
| アプリ | **ECS Fargate** | Lambda は採らない ―― DuckDB のネイティブ依存と、長いビルドが乗らない |
| 持ち主（真実） | **Aurora Serverless v2 (Postgres)** | テナント・defs の版・ビルド履歴。既定方針の OLTP に一致 |
| 列データ | **S3（Parquet）＋ DuckDB** | DuckDB は「持ち主」をやめ、**使い捨ての計算機**として S3 を読む |
| ビルド | **SQS ＋ ワーカー（ECS）** | 口 4 |
| 秘匿値 | **Secrets Manager** | 口 3 |
| 認証 | **Supabase（継続）** | 既定方針。特権キーは基盤に置かない |

DuckDB の役割が「保存する人」から「読む人」に変わるのが、この設計の要点。
[[datastore-architecture-direction]] に書いた段階導入が、そのままこれ。

### いま触らないもの

- **Agent（顧客網内の中継）**: 後から足せる。`app/api/ingest/push` が既に
  「外から平坦な行を受ける」形で、中継が押し込む先としてそのまま使える。
  受け口を作り直す必要が無いので、retrofit の危険が無い。
- **ストリーム / CDC / Iceberg / 仮想テーブル**: 口 1 が決まってからでよい。
- **Marketplace 相当**: 顧客が Git を触らなくなるので最終的には要るが、急がない。

### 順番

1. **口 2 の前段**: `lib/defs/loader.ts` の生 `fs` を寄せる（置き場を知る口を 1 つに戻す）
2. **口 1**: 置き場をハンドル化
3. **口 4**: ビルドを積む形へ
4. **口 3**: 秘匿値のテナント前置き（安い）

1 と 2 を先にするのは、他の口がどちらも「置き場」に依存しているため。

### 決めていただきたいこと

- **顧客データを失わない前提に切り替えるか**（上記 2）。切り替えるなら
  「バックアップは不要」も撤回になり、Aurora のバックアップ・S3 のバージョニングが要る。

---

## ログイン後にワークスペースへ戻す（要件マップ側の変更／6 の全文）

**適用先はこのリポジトリではなく、要件マップ側（DepsMind）の `lib/safe-next.ts`。**
セキュリティに直接効く関数なので、こちらでは書き換えず、変更内容だけを置いておく。

### 何が起きているか

ワークスペース（この基盤）でセッションが切れると、画面は要件マップ側の `/login` へ送る。
そこで `?next=` に戻り先を渡したいが、現在の `safeNextPath` は**内部パスしか通さない**。

```ts
if (!next.startsWith("/")) return "/dashboard";
```

`https://workspace.depsmind.app/requirements` は `/` で始まらないので弾かれ、
ログイン後は `/dashboard` に着く。利用者は自分でワークスペースを開き直すことになる。

### なぜ単純に外部 URL を許してはいけないか

ここは**オープンリダイレクトの入口**そのもの。任意の URL を通すと、
`https://depsmind.app/login?next=https://depsmind-login.example/` のような
リンクを配られたとき、正規ドメインのログイン画面を経由して偽サイトへ送れる。
利用者から見ると「本物のログイン画面から遷移した」ので気づきにくい。

したがって **許可リスト方式**にする。しかも許可先は環境変数で与え、コードに焼かない
（本番・検証・開発でホスト名が違うため）。

### 変更（DepsMind 側 `lib/safe-next.ts`）

```ts
// ログイン後の遷移先(next)を、内部パスと「明示的に許可した自分のホスト」に限る。
// "//" や "/\\" で始まる protocol-relative URL、許可外の外部URLは拒否して既定へ。
//
// 外部を一切許さないと、別ホストに置いた業務基盤（ワークスペース）から
// ログインに送ったとき、戻り先を伝えられず必ず /dashboard に着いてしまう。
// かといって任意の URL を通すと、正規のログイン画面を踏み台にして
// 偽サイトへ誘導できる（オープンリダイレクト）。よって許可リストにする。
//
// NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS: カンマ区切りのホスト名。
// 例: "workspace.depsmind.app,workspace.staging.depsmind.app"
// 未設定なら外部は一切許さない（＝これまでと同じ挙動）。
function allowedHosts(): string[] {
  return (process.env.NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function safeNextPath(next: string | null | undefined): string {
  if (!next) return "/dashboard";

  if (next.startsWith("/")) {
    // protocol-relative（//evil.example）は外部への遷移になる
    if (next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
    return next;
  }

  // 絶対URL。許可したホストの https だけ通す
  const hosts = allowedHosts();
  if (hosts.length === 0) return "/dashboard";
  let url: URL;
  try {
    url = new URL(next);
  } catch {
    return "/dashboard";
  }
  // http は許さない（許すと中間者が書き換えられる）。localhost だけは開発のため例外にしない
  //   ―― 例外を作ると本番の設定ミスで通ってしまう。開発は内部パスで足りる。
  if (url.protocol !== "https:") return "/dashboard";
  // ホスト名は完全一致で見る。endsWith による部分一致は
  // "evil-depsmind.app" が "depsmind.app" に一致してしまうので使わない。
  if (!hosts.includes(url.hostname.toLowerCase())) return "/dashboard";
  return url.toString();
}
```

#### 呼び出し側も直す（3 か所・必須）

`safeNextPath` は絶対 URL を返しうるようになる。今の呼び出し側は
**すべて内部パス前提**なので、そのままだと壊れる。実際のコードを見て確認した 3 か所。

##### 1〜2. `app/auth/callback/route.ts`（49 行目・57 行目）

```ts
return NextResponse.redirect(`${origin}${next}`);
```

`next` が絶対 URL になると
`https://depsmind.apphttps://workspace.depsmind.app/...` という壊れた URL になる。
内部パスのときだけ origin を足す:

```ts
// next は内部パス（"/dashboard"）か、許可済みの絶対 URL のどちらか。
// 絶対 URL に origin を足すと連結された壊れた URL になる。
const dest = next.startsWith("/") ? `${origin}${next}` : next;
return NextResponse.redirect(dest);
```

2 か所とも同じように直す（`dest` を GET の先頭あたりで 1 回作って両方で使うのが簡単）。

##### 3. `app/login/page.tsx`（77 行目）

```ts
router.push(next);
```

`router.push` は Next のルーター内の遷移なので**外部 URL を扱えない**。

```ts
// 別ホスト（ワークスペース）へ戻す場合はルーターでは遷移できない
if (next.startsWith("/")) router.push(next);
else window.location.assign(next);
```

なお同ファイルの 62・98・120 行目は `encodeURIComponent(next)` でクエリに載せているだけなので、
絶対 URL でもそのまま動く（変更不要）。

### 環境変数

| 変数 | 値の例 | 意味 |
|---|---|---|
| `NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS` | `workspace.depsmind.app` | ログイン後に戻ってよい自分のホスト |

未設定なら外部は一切通らない ―― **設定を忘れても危険側に倒れない**。

### こちら側（業務基盤）の対応

ゲートのリンクを `${DEPSMIND_SITE_URL}/login?next=<現在のURL>` にする。
上の変更が入るまでは `next` が無視されて `/dashboard` に着くだけなので、
**先に入れても壊れない**（順番を気にせず適用できる）。

### 確認する項目

- `?next=/dashboard` → これまでどおり通る
- `?next=//evil.example` → `/dashboard` に落ちる
- `?next=https://evil.example` → `/dashboard` に落ちる
- `?next=https://evil-depsmind.app` → `/dashboard` に落ちる（部分一致で通らないこと）
- `?next=http://workspace.depsmind.app` → `/dashboard` に落ちる（https でない）
- `?next=https://workspace.depsmind.app/requirements` → 通る
- 上を通したあと、**実際にログインして**そのホストに着くこと
  （`https://depsmind.apphttps://...` のような連結になっていないこと）

---

## 関連

- [要件マップとの統合](/docs/depsmind/index.md) — 設定・運用・判断の記録
- [移行 SQL](/docs/depsmind/0011_workspace_tenant.sql) — 1 の内容
- [別サービス向けの口](/docs/service-api/index.md) — 用途特化のサービスがこの基盤を借りる 4 本（関門・排他）
- 住民向け LINE 窓口の全文は別リポジトリへ移した（`../line-gateway/docs/playbook.md`）

## 公開ダッシュボードを別サーバで配る

公開すると、`%LOCALAPPDATA%/fdemoc/public/`（`FDEMOC_PUBLIC_DIR` で変更可）に
`<鍵>.html` が 1 枚書き出される。JS も外部ファイルも無く、1 ファイルで完結する（約 7KB、
gzip 2.3KB）。業務アプリ側の `/d/<鍵>` も同じ内容を返すので、どちらで配ってもよい。

**別サーバに分ける理由は速度ではなく、次の 3 つ。**

1. **災害時のアクセス集中から職員を守る。** 住民・報道・他自治体が一斉に見るのは、
   職員が一番忙しいときと重なる。同じサーバだとその負荷が業務画面を巻き添えにする。
2. **公開側に見せてはいけないものを置かない。** 分ければ被災者台帳には物理的に届かない。
   設定で止めるより確実。
3. **承認した内容が勝手に変わらない。** 配るのは写しなので、データが入れ替わっても
   公開ページは変わらない（変えるには人がもう一度「公開内容を更新する」を押す）。

### 配り方

このフォルダをそのまま静的配信に置くだけ。アプリも DB も要らない。

- nginx: `root /path/to/public; autoindex off;`（既定で off）
- Cloudflare Pages / S3 + CloudFront: フォルダごとアップロード
- 手元で確かめる: `python -m http.server 3400`（このフォルダの中で）

**一覧を出させないこと。** 鍵は URL にしか無いので、ディレクトリ一覧が出ると
総なめで拾える。書き出し時に `index.html` を置いているので、たいていの配信は
一覧を作らないが、配信側の設定でも確かめること。

### 2 台で 1 つの DuckDB は開けない

業務アプリを 2 つ同時に動かすと、後から起動したほうが DB を読めず 500 になる
（実際に踏んだ）。だから公開側は **アプリを動かさない**（静的ファイルだけ）。
将来 2 台でデータを共有したくなったら、DuckDB ではなく共有できる DB に替える話になる。
