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
  // あとから足した列。作り直すと登録済みの役割が消えるので alter で足す
  // （`access_scopes` の行の条件と同じ扱い）
  for (const col of ["display_name", "last_seen_at", "idp_groups"])
    await c.run(`alter table members add column if not exists ${col} varchar`);
  return c;
}

/** JSON の列を文字列の配列に戻す。壊れていたら空（所属が増える側に倒さない）。 */
function strings(v: unknown): string[] {
  try {
    const parsed: unknown = JSON.parse(String(v ?? "[]"));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function parse(row: Record<string, unknown>): Member {
  return {
    userId: String(row.user_id),
    email: String(row.email ?? ""),
    displayName: String(row.display_name ?? ""),
    // 不明な値は一般ユーザーに倒す。管理者に倒すと、値が壊れただけで権限が増える
    role: row.member_role === "admin" ? "admin" : "member",
    addedAt: String(row.added_at ?? ""),
    lastSeenAt: String(row.last_seen_at ?? ""),
    idpGroups: strings(row.idp_groups),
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
  displayName?: string;
}): Promise<Member> {
  const c = await ensure();
  const member: Member = {
    userId: input.userId,
    email: input.email,
    displayName: input.displayName ?? "",
    role: input.role,
    addedAt: new Date().toISOString(),
    lastSeenAt: "",
    idpGroups: [],
  };
  const p = await c.prepare(
    `insert into members (user_id, email, member_role, added_at, display_name)
       values ($1,$2,$3,$4,$5)
       on conflict (user_id) do update set email = excluded.email,
         member_role = excluded.member_role, display_name = excluded.display_name`,
  );
  p.bindVarchar(1, member.userId);
  p.bindVarchar(2, member.email);
  p.bindVarchar(3, member.role);
  p.bindVarchar(4, member.addedAt);
  p.bindVarchar(5, member.displayName);
  await p.run();
  return member;
}

/**
 * 発行元から来た写し（氏名・メール・IdP グループ）と最終ログインを書き直す。
 *
 * **役割には触らない。** ここはログインのたびに走るので、役割まで書くと
 * 管理者が画面で変えた値が、本人の次のログインで黙って戻る。
 * 書くかどうかの判断は `needsIdentityRefresh`（純関数）側にある。
 */
export async function refreshIdentity(input: {
  userId: string;
  email: string;
  displayName: string;
  /** null なら触らない（IdP からグループが届いていない＝未設定）。 */
  idpGroups: string[] | null;
}): Promise<void> {
  const c = await ensure();
  const sql =
    input.idpGroups === null
      ? `update members set email = $2, display_name = $3, last_seen_at = $4 where user_id = $1`
      : `update members set email = $2, display_name = $3, last_seen_at = $4, idp_groups = $5
           where user_id = $1`;
  const p = await c.prepare(sql);
  p.bindVarchar(1, input.userId);
  p.bindVarchar(2, input.email);
  p.bindVarchar(3, input.displayName);
  p.bindVarchar(4, new Date().toISOString());
  if (input.idpGroups !== null) p.bindVarchar(5, JSON.stringify(input.idpGroups));
  await p.run();
}

export async function removeMember(userId: string): Promise<void> {
  const c = await ensure();
  const p = await c.prepare("delete from members where user_id = $1");
  p.bindVarchar(1, userId);
  await p.run();
}
