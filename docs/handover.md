---
type: checklist
title: あなたが実行する作業（引き継ぎメモ）
description: Claude 側では実行できない作業と、その理由・手順・失敗したときの見分け方
resource: /docs/handover.md
tags: [handover, deploy, env, operations, access]
timestamp: 2026-12-11
---

# あなたが実行する作業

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

**VM も Cloudflare も無い状態からなら [VM と Cloudflare の立て方](/docs/deploy/index.md)**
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

[docs/depsmind/safe-next-subdomain.md](/docs/depsmind/safe-next-subdomain.md) に全文がある。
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
   確かめる**。効かないときの代案は [VM と Cloudflare の立て方](/docs/deploy/index.md) の 6。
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

### まだ作っていないもの（決めてから足す）

- **列を絞った共有用オントロジー。** 列単位の関門は作っていない（全経路で効いているか
  目視できないため）。代わりに **パイプラインで必要な列だけの型を作って配る**方針にした。
  被災者台帳の 22 項目のうち、他業務に渡すのは基本4情報・支援実績・ステータス・
  現在の避難先あたり、という整理までで止まっている。実際に型を作るときは
  `output.materializeInto` を宣言すること（派生なので上流が変われば古くなる）。
- **引き算の付与。** 「この所属からはこの型だけ外す」は作っていない。足し算だけなら
  「なぜ見えるのか」は付与を 1 つ見つければ答えられるが、引き算が混じると全部を
  突き合わせないと答えられなくなる。必要になったら、その代償を承知のうえで。

# 触らないでほしいもの（理由つき）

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

# 知っておくと迷わないこと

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

# 販売を始める直前に戻ってくること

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

## 関連

- [VM と Cloudflare の立て方](/docs/deploy/index.md) — 4 と 8 の「公開先」の全文（VM・Docker・Tunnel・Access）
- [要件マップとの統合](/docs/depsmind/index.md) — 設定・運用・判断の記録
- [ログイン後の戻り先](/docs/depsmind/safe-next-subdomain.md) — 6 の全文
- [移行 SQL](/docs/depsmind/0011_workspace_tenant.sql) — 1 の内容
- [別サービス向けの口](/docs/service-api/index.md) — 用途特化のサービスがこの基盤を借りる 4 本（関門・排他）
- 住民向け LINE 窓口の全文は別リポジトリへ移した（`../line-gateway/docs/playbook.md`）
