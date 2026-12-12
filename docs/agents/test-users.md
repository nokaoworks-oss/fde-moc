# テストユーザー（取り急ぎの検証用）

エージェントを「その業務の職員」として動かすために作ったアカウント一式。
実際の窓口の形に合わせ、**課・係ごとの所属に複数名**を置いている。
**本番の利用者ではない。**

## 中身

| 置き場 | 件数 | 内容 |
|---|---|---|
| 名簿（`members`） | 18 | 情報政策課の 2 名だけ管理者。氏名は役回りを入れてある |
| 所属（`access_groups`） | 8 | 課・係・センター |
| 所属の割り当て（`access_member_groups`） | 19 | 1 名だけ 2 所属（兼務） |
| 業務（`access_scopes`） | 7 | 触れてよいオブジェクト型と業務アプリ |
| 付与（`access_grants`） | 7 | **すべて所属あて。個人への付与は無い** |

## 所属と人

| 所属 | 利用者 id | メール | 役割 |
|---|---|---|---|
| 税務課 資産税係 | `dv-risai` | risai@example.com | 一般 |
| | `dv-risai-2` | risai-kakaricho@example.com | 一般 |
| | `dv-risai-3` | risai-chosa@example.com | 一般 |
| 福祉課 住宅支援係 | `dv-minashi` | minashi@example.com | 一般 |
| | `dv-minashi-2` | minashi-kakaricho@example.com | 一般（援護係と兼務） |
| 福祉課 援護係 | `dv-gienkin` | gienkin@example.com | 一般 |
| | `dv-gienkin-2` | gienkin-kakaricho@example.com | 一般 |
| | `dv-minashi-2` | （上と同じ人） | 一般 |
| 地域支え合いセンター | `dv-mimamori` | mimamori@example.com | 一般 |
| | `dv-mimamori-2` | mimamori-soudan2@example.com | 一般 |
| | `dv-mimamori-3` | mimamori-soudan3@example.com | 一般 |
| 健康推進課 保健センター | `dv-kenkou` | kenkou@example.com | 一般 |
| | `dv-kenkou-2` | kenkou-hokenshi@example.com | 一般 |
| 危機管理課 被災者支援係 | `dv-daicho` | daicho@example.com | 一般 |
| | `dv-daicho-2` | daicho-kakaricho@example.com | 一般 |
| 災害対策本部 事務局 | `dv-toukatsu` | toukatsu@example.com | 一般 |
| | `dv-toukatsu-2` | honbu-jimu@example.com | 一般 |
| 情報政策課 | `dv-sysadmin` | sysadmin@example.com | **管理者** |
| | `dv-sysadmin-2` | sysadmin-2@example.com | **管理者** |

エージェントは各所属の先頭の id で動く（`docs/agents/index.md`）。

**氏名に架空の人名を入れていない。** 役回りをそのまま名前にしてある
（「罹災証明 係長」など）―― 実在しそうな人名を置くと、サンプルの住民名簿と
見分けが付かなくなる。本物の氏名は、本人がログインしたときに発行元の
`display_name` で上書きされる。

**管理者を 2 名にしてある。** 1 名だと、その人を一般に落とそうとしたとき
「最後の管理者は降格できない」で止まる（`wouldOrphan`）―― 動かせない状態を
テストデータで作らない。

## 所属に配っているもの

| 所属 | 画面の権限 | 業務 |
|---|---|---|
| 税務課 資産税係 | `ontology:read` `issues` `data:raw` | `sc_risai` |
| 福祉課 住宅支援係 | 同上 | `sc_minashi` |
| 福祉課 援護係 | 同上 | `sc_gienkin` |
| 地域支え合いセンター | 同上 | `sc_mimamori` |
| 健康推進課 保健センター | 同上 | `sc_kenkou` |
| 危機管理課 被災者支援係 | 同上 ＋ `ontology:edit` | `sc_daicho` |
| 災害対策本部 事務局 | `ontology:read` `analysis` `issues` | `sc_toukatsu` |
| 情報政策課 | （付与なし。管理者は素通し） | — |

`data:raw` が要るのは、**担当データセットに行を足す口（`/api/datasets/{id}/rows`）が
raw 側にある**ため。統括は読むだけなので持たせていない。

**個人への付与は 1 件も無い。** 同じ係の人が同じものを見られるのは所属のおかげで、
「なぜこの人に見えるのか」の答えが所属 1 つで済む。例外を足したくなったら、
まず所属を分けられないかを問うこと。

## 分かっている穴

- **`data:raw` に業務の絞り込みが無い。** 業務（Scope）が絞れるのは
  オントロジー型・業務アプリ・来歴ファイル・行だけで、データセットは絞れない。
  実測: `dv-risai` は `dv_victim` のインスタンスを **403** で読めないのに、
  その元になる `ds_bdj1qo 被災者台帳` のデータセットは **200 で読め、書ける**。
  いまは「見えても触らない」という運用で凌いでいる（共通作法に明記）。
- **業務アプリの一覧（`/api/dashboard/apps`）は配っていないアプリも返す。**
  中身は `/api/dashboard?id=` で止まる（実測 403）が、**題名・説明・ウィジェット数は
  全アプリぶん見える**。
- **統括は `/api/ci` を読めない**（`data:raw` が要る口のため）。
  CI はシステム管理（`dv-sysadmin`）の担当として切り分けている。
- **業務アプリが、その業務に無い型の行を出している**（アクセス管理の点検に 5 件出る）。
  アプリはアプリ単位で配るので、意図して開いている穴（`dashboardLeaks`）。
  見えている以上、配る前に人が見る前提。

## SSO を入れたらどうなるか

- **名簿に手で足す必要がなくなる。** 初回ログインで自動的に載る（付与はゼロなので
  何も開けない）。いまの 18 名も、本物の利用者 id で入り直せば自然に置き換わる。
- **所属を IdP に任せられる。** アクセス管理の所属に「IdP での呼ばれ方」を書くと、
  その所属はログインのたびに貼り替わる。書かない所属は手で付けたまま。
- **最初の管理者は `FDEMOC_SERVICE_ADMINS`（運営者が指名）で名指しする。**
  これがあれば、下の「名簿を消す」をやっても管理者を失わない。
  指名された人は名簿に載らず、環境変数から外せばその場で一般ユーザーに戻る。

詳しい受け渡しの形（`app_metadata.groups`）は `docs/depsmind/index.md` の
「5. SSO」にある。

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

所属・業務・付与の形はそのまま使えるので、
**本物の利用者 id が分かってから、同じ形で入れ直す**のがよい。
