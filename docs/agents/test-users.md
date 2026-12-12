# テストユーザー（取り急ぎの検証用）

エージェントを「その業務の職員」として動かすために作ったアカウント一式。
**本番の利用者ではない。**

## 中身

| 置き場 | 件数 | 内容 |
|---|---|---|
| 名簿（`members`） | 8 | 担当ごとに 1 名。`dv-sysadmin` だけ管理者 |
| 業務（`access_scopes`） | 7 | 触れてよいオブジェクト型と業務アプリ |
| 付与（`access_grants`） | 7 | 利用者に直接配っている（所属は作っていない） |

所属（グループ）は作っていない。1 担当 1 名なので間に挟む意味が無い。
同じ業務に人を足すときは、所属を作ってそちらに配り替える。

## 配っている権限

業務担当は `ontology:read` ・ `issues` ・ `data:raw`。
`data:raw` が要るのは、**担当データセットに行を足す口（`/api/datasets/{id}/rows`）が
raw 側にある**ため。台帳担当だけ `ontology:edit` を足している。
統括は `ontology:read` ・ `analysis` ・ `issues`（読むだけ）。

## 分かっている穴

- **`data:raw` に業務の絞り込みが無い。** 業務（Scope）が絞れるのは
  オントロジー型・業務アプリ・来歴ファイル・行だけで、データセットは絞れない。
  実測: `dv-risai` は `dv_victim` のインスタンスを **403** で読めないのに、
  その元になる `ds_bdj1qo 被災者台帳` のデータセットは **200 で読め、書ける**。
  いまは「見えても触らない」という運用で凌いでいる（共通作法に明記）。
- **統括は `/api/ci` を読めない**（`data:raw` が要る口のため）。
  CI はシステム管理（`dv-sysadmin`）の担当として切り分けている。

## 本番に移すときに必ずやること

**名簿が空でなくなったので、最初の 1 人が自動で管理者になる仕組み
（`decideRole` の bootstrap）はもう働かない。** 認証（Supabase）を有効にすると、
本物のアカウントは *一般ユーザー* として入ることになり、管理画面を開けない。

消してから始めること:

```sql
-- コントロール DB（%LOCALAPPDATA%/fdemoc/db/control.duckdb）
delete from members;
delete from access_grants;
delete from access_scopes;
delete from access_member_groups;
delete from access_groups;
```

業務（Scope）と付与（Grant）の形はそのまま使えるので、
**本物の利用者 id が分かってから、同じ形で入れ直す**のがよい。
