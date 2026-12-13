import type { Condition } from "@/lib/ontology/filter";
import type { Role } from "./roles";
import { capabilitiesOf, type Capability } from "./capabilities";

/**
 * 所属と業務による「どこまで触れるか」の判断（純関数・副作用なし）。
 *
 * 認可の判断は動かして確かめるのが一番難しい（認証を通さないと再現できない）。
 * IO と混ぜると「たぶん合っている」まま出るので、判断だけここに切り出す
 * （`decideRole` と同じ構え）。
 *
 * ## 組み立て
 *   所属（Group） —— 人のまとまり。1 人が複数に属してよい
 *   業務（Scope） —— 触れてよいデータのまとまり（オブジェクト型・業務アプリ）
 *   付与（Grant） —— 所属 or 個人 に、画面（Capability）と業務（Scope）を結ぶ
 *
 * ## 既定は「何も無い」
 * 付与が無い人は何も開けない。既定を通す側に倒すと、付与の付け忘れが
 * **権限の穴**として静かに残る。何も無い側に倒せば「開けない」と言ってくるので直せる
 * （`FDEMOC_ALLOWED_PLANS` 未設定なら誰も入れない、と同じ）。
 *
 * ## ここを defs に置かない
 * defs は作業空間の人が画面から編集できる。入ってよいかを判定するものを、
 * 入る側が書き換えられてはいけない（規約の唯一の例外）。置き場は管理 DB。
 */

/**
 * 所属。
 *
 * `idpKeys` は、この所属が IdP（Entra ID・Google Workspace など）で何と呼ばれているか。
 * **1 つでも書くと、その所属は IdP が決める**ようになる（ログインのたびに貼り替わる）。
 * 書かなければ従来どおり手で付ける。複数書けるのは、出どころによって
 * グループの id が来たり表示名が来たりするため（`lib/accounts/idp.ts`）。
 */
export type Group = { id: string; label: string; idpKeys?: string[] };

/**
 * 業務。触れてよいデータのまとまり。
 *
 * 列を絞る関門は置かない。列を絞りたいときは **パイプラインで列を選んだ
 * 共有用のオブジェクト型を作り、その型を配る**（raw → パイプライン →
 * オントロジーという、この基盤の筋そのもの）。
 * 関門を全経路で守れているかは目視できないが、どの型を配ったかは画面で見える。
 */
export type Scope = {
  id: string;
  label: string;
  /** 読んでよいオブジェクト型。 */
  objects: string[];
  /** 開いてよい業務アプリ（ダッシュボード）。 */
  dashboards: string[];
  /**
   * 開いてよいデータ来歴ファイル（`defs/lineage/*.json`）。
   *
   * 来歴の全体図は raw を含むので `data:raw` を持つ人にしか出せない。
   * 業務担当者が要るのは「自分の扱う数字がどこから来たか」だけなので、
   * 管理者が必要な範囲を切り出したファイルを作って、業務ごとに配る。
   */
  lineageViews?: string[];
  /**
   * 型ごとの「見えてよい行」。**書かなければその型は全行**。
   *
   * 条件の書式は検証ルール・アプリの絞り込みと同じ（`lib/ontology/filter.ts`）。
   * 認可のためだけの書式を作ると、「検証では書ける条件が権限では書けない」穴が空く。
   */
  rows?: Record<string, Condition[]>;
};

/** 付与の相手。所属にまとめて配るか、1 人だけに配るか。 */
export type Subject = { kind: "group"; id: string } | { kind: "user"; id: string };

/** 誰に、どの画面と、どの業務を。 */
export type Grant = {
  subject: Subject;
  capabilities: Capability[];
  /** Scope の id。 */
  scopes: string[];
};

/**
 * 付与してよい画面の権限。
 *
 * **`admin:members` は入っていない。** 名簿と権限を変える力を付与で配れるようにすると、
 * 配られた側が自分に何でも配れる ―― 付与の仕組みが自分自身を書き換えられてはいけない。
 * これが要る人は管理者にする（アカウント管理で役割を変える）。
 */
export const GRANTABLE: Capability[] = [
  "ontology:read",
  "ontology:edit",
  "data:enter",
  "analysis",
  "issues",
  "data:raw",
  "ops",
];

export function isGrantable(cap: Capability): boolean {
  return GRANTABLE.includes(cap);
}

/** いまの人が触れる範囲。"all" は制限なし（管理者）。 */
export type Access = {
  role: Role;
  capabilities: readonly Capability[];
  objects: "all" | readonly string[];
  dashboards: "all" | readonly string[];
  lineageViews: "all" | readonly string[];
  /**
   * 型 → 行の条件のまとまり（**まとまり同士は or、中は and**）。
   *
   * 型が `objects` にあって、ここに **無ければ全行**。
   * 2 つの業務が同じ型を配っていて片方だけ条件付きなら、条件無しのほうが勝つ
   * （足し算なので、広いほうに寄る）。
   */
  rows: ReadonlyMap<string, readonly (readonly Condition[])[]>;
};

export type AccessInput = {
  role: Role;
  /** 認証運用でなければ null（単体インストール）。 */
  userId: string | null;
  /** その人が属する所属の id。 */
  groupIds: readonly string[];
  grants: readonly Grant[];
  scopes: readonly Scope[];
};

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

/**
 * その人の範囲を決める。
 *
 * 管理者は素通し ―― 名簿と権限を直せる人を、権限で縛っても意味がない
 * （自分で外せる）。縛ったふりをすると、守られていると誤解させるぶん危ない。
 *
 * 一般ユーザーは **所属ぶんと個人ぶんの足し算**。引き算（この所属からは外す）は作らない。
 * 足し算だけなら「なぜ見えるのか」が付与を 1 つ見つければ分かるが、
 * 引き算が混じると全部を突き合わせないと答えられなくなる。
 */
export function effectiveAccess(input: AccessInput): Access {
  if (input.role === "admin")
    return {
      role: "admin",
      capabilities: capabilitiesOf("admin"),
      objects: "all",
      dashboards: "all",
      lineageViews: "all",
      rows: new Map(),
    };

  const mine = input.grants.filter(
    (g) =>
      (g.subject.kind === "group" && input.groupIds.includes(g.subject.id)) ||
      (g.subject.kind === "user" && input.userId !== null && g.subject.id === input.userId),
  );

  // 付与に紛れ込んだ admin:members は無視する（保存時にも弾くが、ここでも通さない。
  // 古い行・手で入れた行が通ると、弾いているつもりの穴になる）
  const capabilities = uniq(mine.flatMap((g) => g.capabilities)).filter((c): c is Capability =>
    isGrantable(c as Capability),
  );

  const byId = new Map(input.scopes.map((s) => [s.id, s]));
  // 消えた業務を指している付与は、その付与ごと無かったことにする（空の業務として扱わない）
  const used = uniq(mine.flatMap((g) => g.scopes))
    .map((id) => byId.get(id))
    .filter((s): s is Scope => s !== undefined);

  // 型ごとに、配っている業務の条件を集める。
  // **条件を書いていない業務が 1 つでもあれば、その型は全行**（足し算なので広いほうに寄る）
  const rows = new Map<string, Condition[][]>();
  const unrestricted = new Set<string>();
  for (const sc of used)
    for (const t of sc.objects) {
      const conds = sc.rows?.[t];
      if (!conds || conds.length === 0) unrestricted.add(t);
      else (rows.get(t) ?? (rows.set(t, []), rows.get(t)!)).push(conds);
    }
  for (const t of unrestricted) rows.delete(t);

  return {
    role: "member",
    capabilities,
    objects: uniq(used.flatMap((s) => s.objects)),
    dashboards: uniq(used.flatMap((s) => s.dashboards)),
    lineageViews: uniq(used.flatMap((s) => s.lineageViews ?? [])),
    rows,
  };
}

/** その画面・経路に入れるか。 */
export function canOpen(access: Access, cap: Capability): boolean {
  return access.capabilities.includes(cap);
}

/** そのオブジェクト型を読んでよいか。 */
export function canReadObject(access: Access, type: string): boolean {
  return access.objects === "all" || access.objects.includes(type);
}

/**
 * その型で見えてよい行の条件（まとまり同士は or）。
 * `null` は **行の制限なし**（全行）。読めない型には呼ばないこと。
 */
export function rowGroupsFor(
  access: Access,
  type: string,
): readonly (readonly Condition[])[] | null {
  return access.rows.get(type) ?? null;
}

/** その業務アプリを開いてよいか。 */
export function canOpenDashboard(access: Access, id: string): boolean {
  return access.dashboards === "all" || access.dashboards.includes(id);
}

/**
 * そのデータ来歴ファイルを開いてよいか。
 *
 * **全体図には使わない。** 全体図は `data:raw`（`canOpen`）で判定する
 * ―― あれは raw のデータセット名・列名・行数をそのまま出すので、
 * ファイルを 1 つ配ったことが全体図を開く理由になってはいけない。
 */
export function canOpenLineageView(access: Access, id: string): boolean {
  return access.lineageViews === "all" || access.lineageViews.includes(id);
}

/**
 * 業務の定義のうち、もう存在しないものを指している行（画面と CI で共用）。
 *
 * 型を消しても業務の定義は残る。残ったまま「この業務には 5 つある」と見えていると、
 * 実際に配られているのは 4 つなのに誰も気づかない。
 */
export function danglingScopeRefs(
  scopes: readonly Scope[],
  knownObjects: readonly string[],
  knownDashboards: readonly string[],
  knownLineageViews: readonly string[] = [],
): { scope: string; kind: "object" | "dashboard" | "lineage"; ref: string }[] {
  const objs = new Set(knownObjects);
  const dashes = new Set(knownDashboards);
  const lins = new Set(knownLineageViews);
  const out: { scope: string; kind: "object" | "dashboard" | "lineage"; ref: string }[] = [];
  for (const s of scopes) {
    for (const o of s.objects) if (!objs.has(o)) out.push({ scope: s.id, kind: "object", ref: o });
    for (const d of s.dashboards)
      if (!dashes.has(d)) out.push({ scope: s.id, kind: "dashboard", ref: d });
    for (const l of s.lineageViews ?? [])
      if (!lins.has(l)) out.push({ scope: s.id, kind: "lineage", ref: l });
  }
  return out;
}

/**
 * どの業務にも入っていないオブジェクト型（画面と CI で共用）。
 *
 * 既定が「何も無い」なので、業務に入れ忘れた型は **管理者以外の誰にも見えない**。
 * 黙って見えないのは、権限を絞ったのか入れ忘れたのか区別できない。挙げて人に見せる。
 */
export function unassignedObjects(
  scopes: readonly Scope[],
  knownObjects: readonly string[],
): string[] {
  const used = new Set(scopes.flatMap((s) => s.objects));
  return knownObjects.filter((o) => !used.has(o));
}

/**
 * 業務アプリが、その業務に入っていない型の行を出していないか（画面と CI で共用）。
 *
 * 業務アプリはアプリ単位で配る（中のウィジェットが読む型までは問わない）。
 * 「件数だけ見せる」を書けるようにするために意図して開けた穴なので、
 * **開いていること自体を見えるようにする。** 表ウィジェットは行をそのまま出すので、
 * 配ったつもりのない型の氏名がアプリ越しに出ることがある。
 */
export function dashboardLeaks(
  scopes: readonly Scope[],
  /** 業務アプリ id → そのアプリが読むオブジェクト型。 */
  dashboardObjects: ReadonlyMap<string, readonly string[]>,
): { scope: string; dashboard: string; objects: string[] }[] {
  const out: { scope: string; dashboard: string; objects: string[] }[] = [];
  for (const s of scopes) {
    const granted = new Set(s.objects);
    for (const d of s.dashboards) {
      const leaked = uniq([...(dashboardObjects.get(d) ?? [])]).filter((o) => !granted.has(o));
      if (leaked.length) out.push({ scope: s.id, dashboard: d, objects: leaked });
    }
  }
  return out;
}

/**
 * 一般公開のダッシュボードを描くときの範囲。
 *
 * **アカウントを持たない人の範囲**なので、ここだけは役割も付与も見ない。
 * 開けるのは渡された業務アプリ 1 本だけで、画面の権限は何も無い。
 *
 * `objects` が "all" なのは、業務アプリが **アプリ単位** で配られるのと同じ扱い
 * （中のウィジェットが読む型までは問わない）。行をそのまま出すウィジェットは
 * 公開側で落とすので（`lib/publish/view.ts`）、ここから出るのは集計だけ。
 * **この関数を他の用途に使わないこと。**
 */
export function publicAccess(dashboardId: string): Access {
  return {
    role: "member",
    capabilities: [],
    objects: "all",
    dashboards: [dashboardId],
    lineageViews: [],
    rows: new Map(),
  };
}
