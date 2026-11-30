---
type: checklist
title: あなたが実行する作業（引き継ぎメモ）
description: Claude 側では実行できない作業と、その理由・手順・失敗したときの見分け方
resource: /docs/handover.md
tags: [handover, deploy, env, operations]
timestamp: 2026-11-15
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

1. [LINE Developers](https://developers.line.biz/console/) でプロバイダーを作り、
   **Messaging API チャネル**を 1 つ作る
2. 「Messaging API設定」で
   - **Webhook URL** に `https://<line-gateway の公開ホスト>/api/line/webhook`
   - **Webhookの利用** をオン
   - **応答メッセージ** をオフ（自動応答が混ざると窓口の返信と二重になる）
   - **あいさつメッセージ** は任意（窓口は友だち追加時に手続きの一覧を返す）
3. **チャネルシークレット**（チャネル基本設定）と
   **長期のチャネルアクセストークン**（Messaging API設定）を発行
4. **line-gateway** の `.env` に足して再起動

```
LINE_CHANNEL_SECRET=<チャネルシークレット>
LINE_CHANNEL_ACCESS_TOKEN=<長期アクセストークン>
PLATFORM_URL=https://<FDE_moc の公開ホスト>
PLATFORM_TOKEN=<下の合言葉と同じ値>
```

5. **FDE_moc** 側に合言葉を置く（これが無いと窓口は 1 行も書けない）

```
FDEMOC_SERVICE_TOKEN=<十分に長いランダム文字列>
FDEMOC_SERVICE_TENANT=<作業空間 id。単体なら未設定でよい>
```

**手元（このマシン）は済んでいる。** 両方の `.env.local` に同じ合言葉を入れてある
（64 桁の乱数。`.env*` は両リポジトリで Git の対象外なので、**公開先では作り直す** ――
手元の値を本番に持っていかない）。残っているのは上の 1〜4、つまり LINE の資格情報だけ。

`LINE_CHANNEL_SECRET` が未設定なら **Webhook はすべて 403**、
`FDEMOC_SERVICE_TOKEN` が未設定なら **連携の口はすべて 401**
（どちらも設定を忘れたときに危険側へ倒れない）。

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

- [要件マップとの統合](/docs/depsmind/index.md) — 設定・運用・判断の記録
- [ログイン後の戻り先](/docs/depsmind/safe-next-subdomain.md) — 6 の全文
- [移行 SQL](/docs/depsmind/0011_workspace_tenant.sql) — 1 の内容
- [別サービス向けの口](/docs/service-api/index.md) — 用途特化のサービスがこの基盤を借りる 4 本（関門・排他）
- 住民向け LINE 窓口の全文は別リポジトリへ移した（`../line-gateway/docs/playbook.md`）
