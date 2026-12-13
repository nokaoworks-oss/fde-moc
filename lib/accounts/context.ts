import { currentSession, isAuthConfigured, NotEntitledError } from "@/lib/auth/session";
import { listMembers, putMember, refreshIdentity } from "./store";
import { applyIdpGroups, groupsOf, listGrants, listGroups, listScopes } from "./access-store";
import { decideRole, needsIdentityRefresh, type Role } from "./roles";
import { idpManagedGroupIds, matchIdpGroups } from "./idp";
import { can, type Capability } from "./capabilities";
import {
  canOpen,
  canReadObject,
  effectiveAccess,
  rowGroupsFor,
  type Access,
} from "./scope";
import { loadRegistry } from "@/lib/defs/loader";
import {
  getObjects,
  getObjectsPage,
  countObjects,
  queryObjects,
  type StoredObject,
} from "@/lib/ontology/store";
import { indexObjects } from "@/lib/ontology/schema";
import { runChecks, type CheckHit } from "@/lib/checks/engine";
import { kindLookup, matchesGroups } from "@/lib/ontology/filter";
import { hasListQuery, type ListQuery } from "@/lib/ontology/list-query";
import {
  columnValuesSql,
  dateDecadesSql,
  listCountSql,
  listRowsSql,
  numericBucketsSql,
  statsSql,
  topValuesSql,
} from "@/lib/ontology/list-sql";
import { bucketSeries, planBuckets } from "@/lib/ontology/list-buckets";

/**
 * 本サービスの運営者が指名した管理者（環境変数）。
 *
 * **defs にも画面にも置かない。** 入ってよいかを判定するものを、
 * 入る側が書き換えられてはいけない（`FDEMOC_ALLOWED_PLANS` と同じ理由）。
 * 作業空間の管理者からも外せない ―― 外せるなら、運営者が立ち上げた直後に
 * 締め出されうる。代わりに **指名されていることを画面に出す**（隠さない）。
 */
export function serviceAdmins(): string[] {
  return (process.env.FDEMOC_SERVICE_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * いまの利用者の役割（server 専用）。
 *
 * 判断そのものは `decideRole` / `needsIdentityRefresh`（純関数・テスト済み）にある。
 * ここは IO だけ ―― 名簿に載せる、写しを書き直す、IdP の所属を貼り替える。
 */
export async function currentRole(): Promise<Role> {
  const authConfigured = isAuthConfigured();
  const session = authConfigured ? await currentSession() : null;
  // 単体インストールでは名簿を読みに行かない（表を作る理由が無い）
  const members = authConfigured ? await listMembers() : [];
  const decision = decideRole({
    authConfigured,
    userId: session?.userId ?? null,
    email: session?.email,
    members,
    serviceAdmins: serviceAdmins(),
  });
  if (!session) return decision.role;

  if (decision.enroll) {
    await putMember({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      role: decision.role,
    });
  }

  const known = members.find((m) => m.userId === session.userId);
  const stale = needsIdentityRefresh({
    member: known,
    email: session.email,
    displayName: session.displayName,
    idpGroups: session.idpGroups,
    nowMs: Date.now(),
  });
  // 新しく載せた人も、写しが古い人も、ここで発行元の値に揃える
  if (decision.enroll || stale) {
    await refreshIdentity({
      userId: session.userId,
      email: session.email,
      displayName: session.displayName,
      idpGroups: session.idpGroups,
    });
    // 所属の貼り替えは **届いたときだけ**。未設定（null）で貼り替えると、
    // SSO を入れる前に手で付けた所属が全部剥がれる
    if (session.idpGroups !== null) {
      const groups = await listGroups();
      const { groupIds } = matchIdpGroups(session.idpGroups, groups);
      await applyIdpGroups(session.userId, groupIds, idpManagedGroupIds(groups));
    }
  }
  return decision.role;
}

/**
 * 権限が無ければ止める。
 *
 * 素通りさせて空の結果を返さないこと ―― 「データが無い」と「見せてもらえない」が
 * 区別できず、権限の穴に気づけなくなる（`currentTenant()` と同じ構え）。
 */
export async function requireCapability(cap: Capability): Promise<Role> {
  const role = await currentRole();
  if (!can(role, cap)) {
    throw new NotEntitledError("この操作には管理者の権限が必要です");
  }
  return role;
}

/**
 * いまの利用者が触れる範囲（server 専用）。判断は `effectiveAccess`（純関数）。
 *
 * 単体インストールと管理者は素通し。一般ユーザーは所属と個人への付与の足し算で、
 * **付与が無ければ何も無い**。
 */
export async function currentAccess(): Promise<Access> {
  const role = await currentRole();
  if (role === "admin" || !isAuthConfigured())
    return effectiveAccess({ role: "admin", userId: null, groupIds: [], grants: [], scopes: [] });
  const session = await currentSession();
  const userId = session?.userId ?? null;
  const [groupIds, grants, scopes] = await Promise.all([
    userId ? groupsOf(userId) : Promise.resolve([]),
    listGrants(),
    listScopes(),
  ]);
  return effectiveAccess({ role, userId, groupIds, grants, scopes });
}

/**
 * そのオブジェクト型を読めなければ止める。
 *
 * **空の結果を返さないこと。** 「データが無い」と「見せてもらえない」が区別できないと、
 * 配り忘れにも権限の穴にも気づけない（`currentTenant()`・`requireCapability` と同じ構え）。
 */
export async function requireObject(type: string): Promise<Access> {
  const access = await currentAccess();
  if (!canReadObject(access, type))
    throw new NotEntitledError(`「${type}」を参照する権限がありません`);
  return access;
}

/**
 * 行の関門。読んできた行を、見えてよいものだけに絞る。
 *
 * 比べ方は属性の **宣言された型** で決める（検証ルール・アプリの絞り込みと同じ規則）。
 * ここだけ別の比べ方にすると、画面に出ている件数と見えてよい件数がずれる。
 */
export async function visibleRows<T extends { attrs: Record<string, unknown> }>(
  type: string,
  items: readonly T[],
  access?: Access,
): Promise<T[]> {
  const a = access ?? (await currentAccess());
  const groups = rowGroupsFor(a, type);
  if (!groups) return [...items];
  const def = indexObjects((await loadRegistry()).objects)[type];
  const kindOf = kindLookup(def?.attributes ?? []);
  return items.filter((i) => matchesGroups(i.attrs, groups, kindOf));
}

/**
 * 一覧画面のための「見えてよい行を、先頭から n 件」。**件数は正確に返す。**
 *
 * 素朴に「SQL で 50 件取ってから権限で 30 件落とす」をやると、50 件出すつもりの
 * 画面に 20 件だけ並び、「全 43 件のうち 20 件」と**嘘の件数**が出る。
 * 行の範囲が配られている人には、全行を読んでから絞って切る（正確さを優先）。
 *
 * 行の範囲が無い人（管理者・範囲を絞っていない業務）は SQL 側で切れるので、
 * 全行をメモリに載せない ―― こちらが大多数で、件数が増えて効くのもこちら。
 */
export async function visibleRowsPage(
  type: string,
  limit: number,
  access?: Access,
): Promise<{ rows: StoredObject[]; total: number }> {
  const a = access ?? (await currentAccess());
  if (!rowGroupsFor(a, type)) {
    const [rows, total] = await Promise.all([getObjectsPage(type, limit), countObjects(type)]);
    return { rows, total };
  }
  const all = await visibleRows(type, await getObjects(type), a);
  return { rows: all.slice(0, limit), total: all.length };
}

/**
 * 一覧の「並び替え・絞り込み」つきの版。**行の関門は同じ**（見えてよい行だけ）。
 *
 * 並び替えも絞り込みも無いときは `visibleRowsPage` と同じ道を通す（件数の正確さの理由もそちら）。
 * ある場合は SQL で絞って並べて切る ―― 行の権限は SQL に **必ず and で** 足すので、
 * 利用者の絞り込みと混ざらない。
 *
 * - `total`: 見えてよい行の総数（絞り込む前）
 * - `matched`: 絞り込みに当てはまる件数。絞り込みが無ければ `total` と同じ
 */
export async function visibleList(
  type: string,
  query: ListQuery,
  limit: number,
  access?: Access,
): Promise<{ rows: StoredObject[]; total: number; matched: number }> {
  const a = access ?? (await currentAccess());
  if (!hasListQuery(query)) {
    const { rows, total } = await visibleRowsPage(type, limit, a);
    return { rows, total, matched: total };
  }
  const def = indexObjects((await loadRegistry()).objects)[type];
  if (!def) return { rows: [], total: 0, matched: 0 };
  const required = rowGroupsFor(a, type) ?? undefined;
  const one = async (f: { sql: string; params: string[] }) =>
    Number((await queryObjects(f.sql, f.params))[0]?.v ?? 0);
  const rf = listRowsSql(type, def, query, required, limit);
  const [raw, total, matched] = await Promise.all([
    queryObjects(rf.sql, rf.params),
    one(listCountSql(type, def, [], required)),
    one(listCountSql(type, def, query.filters, required)),
  ]);
  const rows = raw.map((r) => ({
    id: String(r.id),
    attrs: JSON.parse(String(r.attrs)) as Record<string, unknown>,
  }));
  return { rows, total, matched };
}

export type ColumnStats = {
  /** 対象の行数（絞り込み後） */
  n: number;
  /** 値が入っている行数 */
  filled: number;
  /** 値の種類数 */
  kinds: number;
  /** 数値型: 数値として読めた件数（入っているのに読めない値は filled との差） */
  readable?: number;
  sum?: number;
  avg?: number;
  median?: number;
  /** 数値型・日付型 */
  min?: number | string;
  max?: number | string;
  /** 数値型以外: 多い値の上位（`TOP_VALUES` 件まで） */
  top?: { value: string; count: number }[];
  /** 分布のグラフ。数値は区間ごと・日付は年代ごとは縦棒、それ以外は値ごとの横棒。 */
  chart?: { kind: "column" | "bar"; data: { key: string; value: number }[] };
};

/** 「多い値」に出す件数の上限。 */
export const TOP_VALUES = 10;

/**
 * ある列の統計値。**見えてよい行の、絞り込み後の行**で数える
 * （一覧に出ている行と同じ範囲。権限の外の行が合計に混ざらない）。
 */
export async function visibleStats(
  type: string,
  attribute: string,
  query: ListQuery,
  access?: Access,
): Promise<ColumnStats | null> {
  const a = access ?? (await currentAccess());
  const def = indexObjects((await loadRegistry()).objects)[type];
  const attr = def?.attributes.find((x) => x.name === attribute);
  if (!def || !attr) return null;
  const required = rowGroupsFor(a, type) ?? undefined;
  const sf = statsSql(type, def, attribute, query.filters, required);
  const r = (await queryObjects(sf.sql, sf.params))[0] ?? {};
  const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
  const out: ColumnStats = {
    n: Number(r.n ?? 0),
    filled: Number(r.filled ?? 0),
    kinds: Number(r.kinds ?? 0),
  };
  if (attr.type === "number") {
    out.readable = Number(r.readable ?? 0);
    out.sum = num(r.sum);
    out.avg = num(r.avg);
    out.median = num(r.median);
    out.min = num(r.min);
    out.max = num(r.max);
    if (out.min !== undefined && out.max !== undefined) {
      const plan = planBuckets(out.min, out.max, r.all_int !== false);
      const bf = numericBucketsSql(type, def, attribute, query.filters, required, plan);
      const counts = new Map(
        (await queryObjects(bf.sql, bf.params)).map((b) => [Number(b.b), Number(b.v)] as const),
      );
      out.chart = { kind: "column", data: bucketSeries(plan, counts) };
    }
  } else {
    if (attr.type === "date") {
      out.min = r.min === null || r.min === undefined ? undefined : String(r.min);
      out.max = r.max === null || r.max === undefined ? undefined : String(r.max);
    }
    const tf = topValuesSql(type, def, attribute, query.filters, required, TOP_VALUES);
    out.top = (await queryObjects(tf.sql, tf.params)).map((t) => ({
      value: String(t.k),
      count: Number(t.v),
    }));
    if (attr.type === "date") {
      // 日付は値ごとでは 1 件ずつになりがち。年代ごとに数える（古い順）
      const df = dateDecadesSql(type, def, attribute, query.filters, required);
      const decades = (await queryObjects(df.sql, df.params)).map((d) => ({
        key: String(d.k),
        value: Number(d.v),
      }));
      out.chart = { kind: "column", data: decades.slice(-12) };
    } else {
      out.chart = { kind: "bar", data: out.top.map((t) => ({ key: t.value, value: t.count })) };
    }
  }
  return out;
}

/** 値の一覧に出す種類数の上限（これを超えたら、検索で絞ってもらう）。 */
export const COLUMN_VALUES_LIMIT = 200;

export type ColumnValues = {
  /** 値（空白は ""）と件数。数値型は数の順、それ以外は読み順。空白は最後。 */
  values: { value: string; count: number }[];
  /** 上限を超えて、一部しか並べていないか。 */
  truncated: boolean;
};

/**
 * 表計算のフィルターの選択肢 ―― ある列にある値と、その件数。
 *
 * **見えてよい行だけで数える**（権限の外の行の値は、選択肢にも件数にも出ない）。
 * いまの絞り込みのうち、この列の「値の一覧」による絞り込みは外す
 * （自分の絞り込みを残すと、外した値が選択肢から消えて戻せない）。
 */
export async function visibleColumnValues(
  type: string,
  attribute: string,
  query: ListQuery,
  search: string,
  access?: Access,
): Promise<ColumnValues | null> {
  const a = access ?? (await currentAccess());
  const def = indexObjects((await loadRegistry()).objects)[type];
  const attr = def?.attributes.find((x) => x.name === attribute);
  if (!def || !attr) return null;
  const required = rowGroupsFor(a, type) ?? undefined;
  const filters = query.filters.filter((f) => !(f.attribute === attribute && f.op === "in"));
  const f = columnValuesSql(type, def, attribute, filters, required, search, COLUMN_VALUES_LIMIT);
  const raw = (await queryObjects(f.sql, f.params)).map((r) => ({
    value: String(r.k ?? ""),
    count: Number(r.v),
  }));
  const truncated = raw.length > COLUMN_VALUES_LIMIT;
  const values = raw.slice(0, COLUMN_VALUES_LIMIT);
  const collator = new Intl.Collator("ja");
  const asNum = (v: string) => Number(v.replace(/,/g, ""));
  const numeric = attr.type === "number";
  values.sort((x, y) => {
    // 空白は最後
    if ((x.value === "") !== (y.value === "")) return x.value === "" ? 1 : -1;
    if (numeric) {
      const nx = asNum(x.value);
      const ny = asNum(y.value);
      // 数として読めない値は、数の後ろに文字として並べる
      if (Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
      if (Number.isFinite(nx) !== Number.isFinite(ny)) return Number.isFinite(nx) ? -1 : 1;
    }
    return collator.compare(x.value, y.value);
  });
  return { values, truncated };
}

/**
 * データの妥当性検証の結果を、**いまの利用者に見えてよい範囲だけ** で返す。
 * 読めない型のルールは出さず、件数・代表例は見えてよい行で数える（`CheckScope`）。
 * issue 管理が使う口 ―― 業務の担当者にも出すので、全件を返す `runChecks(reg)` を直接使わない。
 */
export async function visibleCheckHits(access?: Access): Promise<CheckHit[]> {
  const a = access ?? (await currentAccess());
  return runChecks(await loadRegistry(), {
    readable: (type) => canReadObject(a, type),
    rows: (type, objs) => visibleRows(type, objs, a),
  });
}

/**
 * 読める型・読める行だけに絞る（横断検索のように、複数の型をまたいで返す場所で使う）。
 *
 * 型だけ絞って行を絞らないと、配っていない地区の氏名が検索結果のタイトルとして出る。
 */
export async function filterReadable<T extends { type: string; attrs: Record<string, unknown> }>(
  items: readonly T[],
): Promise<T[]> {
  const access = await currentAccess();
  if (access.objects === "all") return [...items];
  const kept = items.filter((i) => canReadObject(access, i.type));
  const byType = new Map<string, T[]>();
  for (const i of kept) (byType.get(i.type) ?? (byType.set(i.type, []), byType.get(i.type)!)).push(i);
  const out: T[] = [];
  for (const [type, list] of byType) out.push(...(await visibleRows(type, list, access)));
  // 型ごとにまとめた順ではなく、元の並びに戻す（検索の並びは関門の都合で変えない）
  const keep = new Set(out);
  return kept.filter((i) => keep.has(i));
}

/** その画面・経路に入れるか（付与を見る版の `can`）。 */
export async function currentCan(cap: Capability): Promise<boolean> {
  return canOpen(await currentAccess(), cap);
}
