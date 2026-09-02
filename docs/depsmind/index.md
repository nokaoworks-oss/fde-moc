---
type: playbook
title: 要件マップ（DepsMind）との統合
description: ヒアリングで描いた図を型・属性・課題にし、できた仕様を図に戻すまでの、設定と運用の手引き
resource: /docs/depsmind/index.md
tags: [integration, depsmind, tenant, auth, requirements]
timestamp: 2026-09-03
---

# 要件マップとの統合

要件マップ（DepsMind）で業務を聞き取り、この基盤で型・属性にしてモックまで作る。
できた仕様は、要件マップ側に**新しいマップ**として戻して説明に使う。

```
要件マップ ──① 型・属性・関係の下書き ──▶ この基盤（人が確認して確定）
           └─ ② 未チェック＝聞けていないこと ──▶ issue
要件マップに新しいマップ ◀── ③ 仕様マップ ──────────┘
```

## 前提: 1 つのアカウント、2 つのデプロイ

要件マップは Cloudflare Workers ＋ Supabase、この基盤は DuckDB とファイル（Git）を使うため
Node が動くホストと永続ボリュームが要る。**同じ場所には置けない**。
統合とは「1 つに混ぜる」ことではなく、**2 つのデプロイを 1 つのアカウントで束ねる**こと。

| | 要件マップ | この基盤 |
|---|---|---|
| ログイン・課金 | 持つ（Supabase Auth / Stripe） | **持たない** |
| 実行環境 | Cloudflare Workers | Node コンテナ ＋ 永続ボリューム |
| 保存 | Supabase PostgreSQL | DuckDB ＋ defs（Git） |

この基盤は毎リクエスト、本人のトークンで発行元に問い合わせて本人とプランを確かめる。
自前で JWT を開かないのは、署名検証を手書きすると alg 混同・exp 未確認・鍵の取り違えの
どれかを必ず踏むため。往復のコストは 60 秒のキャッシュで消している。

## 設定

### 1. 要件マップ側の Supabase

[0011_workspace_tenant.sql](/docs/depsmind/0011_workspace_tenant.sql) を DepsMind の
`supabase/migrations/` に置き、SQL Editor で実行する。`profiles.tenant_id` が増える。

### 2. この基盤の環境変数

| 変数 | 要否 | 意味 |
|---|---|---|
| `SUPABASE_URL` | 認証運用で必須 | 要件マップ側の Supabase URL |
| `SUPABASE_ANON_KEY` | 認証運用で必須 | 同 anon キー（**service_role は置かない**） |
| `FDEMOC_ALLOWED_PLANS` | 認証運用で必須 | 入れるプラン（例 `pro,business,enterprise`） |
| `DEPSMIND_SITE_URL` | マップ連携に必要 | 要件マップ側の URL（例 `https://depsmind.app`） |
| `FDEMOC_DATA_DIR` | コンテナで必須 | 永続ボリューム。作業空間ごとの DB・定義がこの下に並ぶ |

**認証を切るフラグは無い。** `SUPABASE_URL` と `SUPABASE_ANON_KEY` があれば必ず検証する。
フラグで無効化できるようにすると、本番でそれが立っていた事故がいつか必ず起きる。
両方が無い場合は認証の無い単体インストールとして動く（手元の開発はこれ）。

`FDEMOC_ALLOWED_PLANS` が未設定だと**誰も入れない**。開いたまま公開されるより、
入れないほうがましなので、そう倒してある。

### 3. cookie を共有できる配置にする

同じ親ドメインに置き、Supabase の cookie ドメインを親（例 `.depsmind.app`）にする。

```
depsmind.app            要件マップ
workspace.depsmind.app  この基盤
```

サーバ間・SDK からは `Authorization: Bearer <token>` でも受ける。

### 4. 作業空間を割り当てる

契約したら、その会社の席全員の `profiles.tenant_id` に同じ値を入れる（service_role で）。

```sql
update public.profiles set tenant_id = 'acme' where id in ('...', '...');
```

未設定なら利用者 id がそのまま作業空間になる（1人1空間）。

## 運用

### 読み替えの規約を現場に合わせる

第 1 階層を「もの」と読むか、そこに業務領域を置いて第 2 階層を「もの」と読むかは
現場ごとに違う。これはコードの分岐ではなく [defs/settings/requirement-mapping.json](/defs/settings/requirement-mapping.json)
で決める。型を推し量る語（「金額」→数値 など）も同じファイルにある。

### 確認は省かない

下書きは**提案しか作らない**。マップのノードは人が話した言葉で、AI が生成したものも
混ざる。素通しにすると「AI が書いた文字列を AI が型付けして、誰も検証しないまま
実装の唯一の真実になる」。その代わり確認は 1 画面で終わるようにしてある。

### 読み直しても二重にならない

突き合わせの鍵は表示名ではなく**ノード id**。マップ側で名前を書き換えても同じ型として
更新される。この理由から、取り込みは書き出した Markdown ではなく **API 越しに実マップを読む**
のが本筋になる（Markdown 経由だとノード id が作り直され、鍵にできない）。

マップから消えた属性は、定義からは消さない。属性を消すと既に入っている値が読めなくなる。
マップは打合せの記録であって、実データの正本ではない。

### 仕様マップは別のマップに作る

ヒアリングのマップには書き戻さない。「顧客が言ったこと」と「こちらが決めたこと」を
同じ紙に混ぜると、後から区別できなくなる。別マップなら並べて差分を説明できる。
送るのは定義（型名・属性名・関係）だけで、実データは出ない
（生成関数の引数が定義しか受け取らないので、構造上そうなる）。

## 関連

- [ブランチ管理](/lib/branches/git.ts) — 定義は Git、データはブランチ別 DuckDB
- [取込の列突き合わせ](/lib/ingest/columns.ts) — 「並び順で当てない」の先例
