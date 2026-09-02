-- 要件マップ側（DepsMind）の Supabase に適用する移行。
-- このファイルは業務基盤側のリポジトリに置いてあるが、適用先は DepsMind の Supabase。
-- 向こうの supabase/migrations/ に同じ内容を置いてから、SQL Editor で実行すること。
--
-- 背景:
--   要件マップで聞いた内容を、そのまま業務基盤で型・属性にしてモックまで作る。
--   両者は別のホスティングで動くが、ログインと課金はここに一本化し、
--   業務基盤は認証基盤を持たない（同じ人が 2 回ログインする形を作らない）。
--
--   業務基盤は毎リクエスト、本人のトークンで
--     GET /auth/v1/user             … 本人確認
--     GET /rest/v1/profiles?id=eq.  … プランと所属作業空間
--   を読むだけで判定する。特権キー（service_role）は業務基盤側に置かない
--   ―― 置けば、そちらが破られた瞬間に全利用者のマップが読める。
--
-- tenant_id（作業空間）:
--   業務基盤のデータ・定義を分ける単位。**利用者 id ではない**。
--   席をまとめて買う契約（5席・20席）では、同じ会社の全員が同じ作業空間を使う。
--   利用者ごとに分けると、同じ会社の 5 人が 5 つの別々の基盤を持つことになり、
--   チームで使うという前提が壊れる。
--   null のときは業務基盤側が「利用者 id を作業空間 id とみなす」（＝1人1空間）。
--
--   利用者自身は書き換えられない。書き換えられると、値を他社のものに変えるだけで
--   他社のデータに入れてしまう。0005 で profiles の UPDATE は display_name だけに
--   絞ってあるので、列を足すだけで自動的に読み取り専用になる（下で明示的に再確認する）。
--   値の設定は service_role（＝運用者）が契約時に行う。

alter table public.profiles
  add column if not exists tenant_id text;

-- 作業空間 id はディレクトリ名になる。業務基盤側でも検証するが、
-- 入り口でも縛っておく（`../` を含む値を保存させない）。
alter table public.profiles
  drop constraint if exists profiles_tenant_id_format;
alter table public.profiles
  add constraint profiles_tenant_id_format
  check (tenant_id is null or tenant_id ~ '^[A-Za-z0-9_-]{1,64}$');

-- 同じ作業空間の席をまとめて引く運用のため。
create index if not exists profiles_tenant_id_idx on public.profiles (tenant_id);

-- 念のため再宣言: 利用者が書けるのは display_name だけ。
-- （0005 適用済みなら変化しない。列を足したあとに UPDATE 権限が広がっていないことの確認を兼ねる）
revoke update on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
