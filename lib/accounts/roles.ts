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

/**
 * 作業空間に属する人。認証そのものは発行元（Supabase）が持つので、ここが決めるのは役割だけ。
 *
 * **氏名とメールは発行元の写し。** 他人の氏名を発行元に問い合わせるには特権キー
 * （service_role）が要るが、それはこちらに置かない方針なので、写しを持つしかない。
 * 写しは **ログインのたびに書き直す**（`needsIdentityRefresh`）。古さの上限は
 * `lastSeenAt` で分かるので、画面にはそれも出すこと ―― 出さないと、
 * 変わった氏名が変わらないまま何年も名簿に残る。
 */
export type Member = {
  /** 発行元の利用者 id。氏名やメールは変わるが、これは変わらない。 */
  userId: string;
  email: string;
  /** 発行元の表示名の写し。一度もログインしていない人は空。 */
  displayName: string;
  role: Role;
  addedAt: string;
  /** 最後にログインを確かめた時刻。空＝一度も入っていない。 */
  lastSeenAt: string;
  /** 最後のログインで IdP から届いたグループ名（対応表の点検に使う）。 */
  idpGroups: string[];
};

export type RoleInput = {
  /** 認証運用か。偽なら単体インストール（この端末の持ち主しかいない）。 */
  authConfigured: boolean;
  /** いまの利用者。認証運用でなければ null。 */
  userId: string | null;
  /** いまの利用者のメール。サービス管理者が指名した人かを見るために使う。 */
  email?: string;
  /** この作業空間の名簿。 */
  members: Member[];
  /**
   * **本サービスの運営者が指名した管理者**のメール
   *（環境変数 `FDEMOC_SERVICE_ADMINS`。`FDEMOC_ALLOWED_PLANS` と同じ置き場）。
   *
   * 作業空間を立ち上げるとき、最初の管理者は中の人には作れない（名簿が空なので
   * 誰も管理者にできない）。かといって「先着が管理者」だけに頼ると、
   * SSO では職員が先に 1 人入っただけで取り違える。運営者が名指しできる道を残す。
   *
   * **defs にも画面にも置かない。** 作業空間の中から書けるようにすると、
   * 入ってよいかの判定を入る側が書き換えられる（規約の唯一の例外と同じ）。
   */
  serviceAdmins?: readonly string[];
};

export type RoleDecision = {
  role: Role;
  /**
   * 名簿に書くべきか。書くときの役割は `role`。
   *
   * **初回ログインで必ず書く。** SSO では管理者が利用者 id（発行元の UUID）を
   * 事前に知る方法が無く、「名簿に手で足してから来てもらう」が成立しない
   * ―― 採用のたびに DB を覗くことになる。載せても **付与はゼロなので何も見えない**
   * （既定は「何も無い」）。載ることで、管理者の画面に出て所属を付けられるようになる。
   */
  enroll: boolean;
};

/** メールの比較用。発行元ごとに大小の扱いが違うので、ここで揃える。 */
function normEmail(s: string): string {
  return s.trim().toLowerCase();
}

/**
 * 運営者が指名した管理者か。
 *
 * **指名は「常に管理者」であって、1 回限りの昇格ではない。** 1 回限りにすると、
 * 作業空間の管理者が全員いなくなったとき（退職・異動・取り違えた降格）、
 * 誰も直せない状態が残り、復旧に DB を直接触ることになる。
 */
export function isServiceAdmin(email: string, serviceAdmins: readonly string[]): boolean {
  const e = normEmail(email);
  if (e === "") return false; // 空同士を一致させない
  return serviceAdmins.map(normEmail).includes(e);
}

export function decideRole(input: RoleInput): RoleDecision {
  // 単体インストールには応対すべき「他人」がいない。この端末の持ち主が全部できる
  if (!input.authConfigured) return { role: "admin", enroll: false };

  // 認証運用なのに利用者が分からないなら、何も与えない
  if (!input.userId) return { role: "member", enroll: false };

  const named = (input.serviceAdmins ?? []).filter((e) => e.trim() !== "");

  // 運営者の指名は名簿より先に見る。名簿に一般ユーザーとして載っていても、
  // 指名されていれば管理者（でないと、中の人が自分で指名を外せてしまう）。
  //
  // **名簿には載せない。** 載せると、環境変数から外したあとも管理者の行が残り、
  // 「運営者のアクセスを切ったつもりが切れていない」になる。
  // 指名は環境変数だけが出どころで、消せば即座に消える。
  if (isServiceAdmin(input.email ?? "", named)) return { role: "admin", enroll: false };

  const found = input.members.find((m) => m.userId === input.userId);
  if (found) return { role: found.role, enroll: false };

  // 指名が無いまま名簿が空 = 作業空間の最初の 1 人。従来どおり管理者にする。
  // ここを一般に倒すと、**誰も管理者になれない作業空間**ができる（必ず起きる）。
  // 指名があるならこの道は塞ぐ ―― 職員が先に 1 人入っただけで取り違えるため
  if (input.members.length === 0 && named.length === 0) return { role: "admin", enroll: true };

  // それ以外は一般ユーザーとして載せる。付与はゼロなので、載っても何も開けない
  return { role: "member", enroll: true };
}

/**
 * 名簿に持っている写し（氏名・メール・IdP グループ）を書き直すべきか。
 *
 * **毎リクエストで書かない。** 役割の判定は全経路で走るので、
 * そのたびに書くと読み取りだけの画面が書き込みを起こす。
 * 中身が変わったときと、`staleMs` を過ぎたとき（＝最終ログインの更新）だけにする。
 */
export function needsIdentityRefresh(input: {
  member: Member | undefined;
  email: string;
  displayName: string;
  /** IdP から届いたグループ。null＝届いていない（IdP 未設定）ので、触らない。 */
  idpGroups: string[] | null;
  nowMs: number;
  staleMs?: number;
}): boolean {
  const m = input.member;
  if (!m) return false; // 名簿に無い人は enroll 側で書く
  if (m.email !== input.email || m.displayName !== input.displayName) return true;
  if (input.idpGroups !== null && !sameList(m.idpGroups, input.idpGroups)) return true;
  const seen = Date.parse(m.lastSeenAt);
  if (Number.isNaN(seen)) return true;
  return input.nowMs - seen >= (input.staleMs ?? 5 * 60_000);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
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
