/**
 * 役割（ロール）の判定。**判断だけを純関数に切り出す。**
 *
 * 認可の判断は、動かして確かめるのが一番難しい部分になる
 * （認証を実際に通さないと再現できないため）。IO と混ぜると、
 * 「たぶん合っている」まま出ることになる。判断だけ分けてあれば単体で試せる。
 *
 * 役割は 2 つしかない。増やすなら、増やす理由のほうを先に書くこと ――
 * 役割が増えるほど「この人は何が見えるのか」を誰も即答できなくなる。
 */

export type Role = "admin" | "member";

/** 作業空間に属する人。認証そのものは発行元（Supabase）が持つので、ここは役割だけ。 */
export type Member = {
  /** 発行元の利用者 id。表示名やメールは変わるが、これは変わらない。 */
  userId: string;
  email: string;
  role: Role;
  addedAt: string;
};

export type RoleInput = {
  /** 認証運用か。偽なら単体インストール（この端末の持ち主しかいない）。 */
  authConfigured: boolean;
  /** いまの利用者。認証運用でなければ null。 */
  userId: string | null;
  /** この作業空間の名簿。 */
  members: Member[];
};

export type RoleDecision = {
  role: Role;
  /**
   * 名簿へ書き込むべきか（最初の 1 人を管理者として記録する）。
   *
   * 名簿が空のときに「全員が一般ユーザー」にすると、**誰も管理者になれない**。
   * 作業空間が作られた直後がまさにその状態なので、必ず起きる。
   * かといって「空なら全員が管理者」という暗黙の規則にすると、
   * 誰が管理者なのか画面から分からない。
   * **最初の 1 人を名簿に書いて明示する** ―― 以後は普通の判定に戻る。
   */
  bootstrap: boolean;
};

export function decideRole(input: RoleInput): RoleDecision {
  // 単体インストールには応対すべき「他人」がいない。この端末の持ち主が全部できる
  if (!input.authConfigured) return { role: "admin", bootstrap: false };

  // 認証運用なのに利用者が分からないなら、何も与えない
  if (!input.userId) return { role: "member", bootstrap: false };

  const found = input.members.find((m) => m.userId === input.userId);
  if (found) return { role: found.role, bootstrap: false };

  // 名簿が空 = 作業空間の最初の 1 人。管理者として記録する
  if (input.members.length === 0) return { role: "admin", bootstrap: true };

  // 名簿はあるが載っていない人。既定は一般ユーザー（足りなければ管理者が足す）
  return { role: "member", bootstrap: false };
}

/**
 * 管理者を減らしてよいか。
 *
 * 最後の 1 人を一般ユーザーに落とす／外すのを通すと、**誰も管理できない作業空間**ができる。
 * 復旧には DB を直接触るしかなくなるので、ここで止める。
 */
export function wouldOrphan(members: Member[], userId: string): boolean {
  const admins = members.filter((m) => m.role === "admin");
  return admins.length === 1 && admins[0].userId === userId;
}
