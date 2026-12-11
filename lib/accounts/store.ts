import { getControlConnection } from "@/lib/ontology/store";
import type { Member, Role } from "./roles";

/**
 * 作業空間の名簿（DuckDB, server 専用）。
 *
 * **ログインそのものはここに無い。** 認証・パスワード・招待は発行元（Supabase）が持つ
 * （`lib/auth/session.ts` の方針）。この表が決めるのは「その人がこの作業空間で
 * 何をしてよいか」だけ。だから利用者を消しても、相手のログインは消えない。
 *
 * **defs ではなく DB に置く。** defs は作業空間の人が画面から編集できるので、
 * 役割を defs に置くと一般ユーザーが自分を管理者にできる。
 * 入ってよいかを判定するものを、入る側が書き換えられてはいけない
 * （`FDEMOC_ALLOWED_PLANS` を環境変数に置いているのと同じ理由）。
 *
 * 置き場はコントロール DB なので、作業空間ごとに物理的に分かれる
 * （`lib/storage/paths.ts`）。呼び出し側はテナントを意識しない。
 */

async function ensure() {
  const c = await getControlConnection();
  await c.run(
    `create table if not exists members (
       user_id varchar primary key, email varchar,
       member_role varchar, added_at varchar
     )`,
  );
  return c;
}

function parse(row: Record<string, unknown>): Member {
  return {
    userId: String(row.user_id),
    email: String(row.email ?? ""),
    // 不明な値は一般ユーザーに倒す。管理者に倒すと、値が壊れただけで権限が増える
    role: row.member_role === "admin" ? "admin" : "member",
    addedAt: String(row.added_at ?? ""),
  };
}

export async function listMembers(): Promise<Member[]> {
  const c = await ensure();
  const r = await c.run(
    "select * from members order by case member_role when 'admin' then 0 else 1 end, email",
  );
  return ((await r.getRowObjects()) as Record<string, unknown>[]).map(parse);
}

/** 追加、または役割の上書き。同じ人を 2 回足しても増えない。 */
export async function putMember(input: {
  userId: string;
  email: string;
  role: Role;
}): Promise<Member> {
  const c = await ensure();
  const member: Member = { ...input, addedAt: new Date().toISOString() };
  const p = await c.prepare(
    `insert into members values ($1,$2,$3,$4)
       on conflict (user_id) do update set email = excluded.email, member_role = excluded.member_role`,
  );
  p.bindVarchar(1, member.userId);
  p.bindVarchar(2, member.email);
  p.bindVarchar(3, member.role);
  p.bindVarchar(4, member.addedAt);
  await p.run();
  return member;
}

export async function removeMember(userId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from members where user_id = $1");
  p.bindVarchar(1, userId);
  await p.run();
}
