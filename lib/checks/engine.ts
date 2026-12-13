import { getObjects, type StoredObject } from "@/lib/ontology/store";
import { indexObjects, type CheckDef, type OntologyRegistry } from "@/lib/ontology/schema";
import { kindLookup, matchesAll } from "@/lib/ontology/filter";
import { acksFor, fingerprintOf } from "@/lib/checks/acks";

/**
 * データの妥当性検証（server専用）。
 *
 * 「入力された値を正しいと思い込まない」ための仕組み。取り込み元がどこであれ、
 * 人が入れた値には誤りが混じる前提で、疑わしいインスタンスを挙げる。
 *
 * **自動では直さない。** 挙げるだけで、直すかどうかは人が決める。
 * システムが辻褄を合わせにいくと、今度はその結果を誰も検証しなくなる。
 *
 * 判定条件は defs（`defs/checks/*.json`）にあり、ここには業務の知識を持たない。
 *
 * 「見たうえで直さないと判断した」ものは、確認済みとして数から外す（lib/checks/acks.ts）。
 * 消せない警告が積み上がると、やがて誰も読まなくなるため。ただし外れるのは
 * **確認したときの値のまま** のあいだだけで、値が変われば黙って戻ってくる。
 */

export type CheckHit = {
  id: string;
  label: string;
  severity: "warn" | "error";
  message: string;
  hint?: string;
  object: string;
  objectLabel: string;
  /** まだ確認していない件数。画面が「要確認」として出すのはこの数。 */
  count: number;
  /** 確認済みとして数から外した件数。 */
  acknowledged: number;
  /** 画面に出す代表例（全部出しても読めない）。未確認のものだけ。 */
  examples: { id: string; title: string }[];
};

const MAX_EXAMPLES = 5;

/**
 * 見せる範囲の絞り込み（利用者ごとの権限）。省くと全件（管理者・CI 向け）。
 *
 * 件数も代表例も **見えてよい行だけ** で数える。絞らずに数えて例だけ隠すと、
 * 「3 件」と出ているのに 1 件も開けない画面になり、権限の外の行の数まで漏れる。
 */
export type CheckScope = {
  readable: (type: string) => boolean;
  rows: (type: string, objs: StoredObject[]) => Promise<StoredObject[]>;
};

/** インスタンスを一言で表す（先頭の非空属性。無ければ ID）。 */
function titleOf(id: string, attrs: Record<string, unknown>, order: string[]): string {
  for (const a of order) {
    const v = String(attrs[a] ?? "").trim();
    if (v) return `${id}（${v}）`;
  }
  return id;
}

/**
 * 1 本のルールを走らせる。対象型が無ければ null（定義の消し忘れで落とさない）。
 * 保存前の下見にも使う ―― 当てずっぽうで保存すると、消せない警告が増えるだけになる。
 */
export async function runOne(
  def: CheckDef,
  reg: Pick<OntologyRegistry, "objects">,
  scope?: CheckScope,
): Promise<CheckHit | null> {
  const objDef = indexObjects(reg.objects)[def.object];
  if (!objDef) return null;
  if (scope && !scope.readable(def.object)) return null;
  const all = await getObjects(def.object);
  const objs = scope ? await scope.rows(def.object, all) : all;
  const order = objDef.attributes.map((a) => a.name);

  // 比べ方は属性の型で決める（数値型なら 007 = 7、文字型なら別の値）。
  const kindOf = kindLookup(objDef.attributes);
  const hits = objs.filter((o) => matchesAll(o.attrs, def.when, kindOf));
  if (hits.length === 0) return null;

  // 確認済みは数から外す。ただし確認したときの値と違っていれば失効させる
  // ―― でないと「確認済み」が、あとから入った誤りを隠す蓋になる。
  const acks = await acksFor(def.id);
  const open = hits.filter((o) => {
    const a = acks.get(o.id);
    return !a || a.fingerprint !== fingerprintOf(def, o.attrs);
  });

  return {
    id: def.id,
    label: def.label,
    severity: def.severity,
    message: def.message,
    hint: def.hint,
    object: def.object,
    objectLabel: objDef.label,
    count: open.length,
    acknowledged: hits.length - open.length,
    examples: open.slice(0, MAX_EXAMPLES).map((o) => ({
      id: o.id,
      title: titleOf(o.id, o.attrs, order),
    })),
  };
}

/** 全ルールを走らせ、当てはまったものだけ返す（重い順）。 */
export async function runChecks(reg: OntologyRegistry, scope?: CheckScope): Promise<CheckHit[]> {
  const out: CheckHit[] = [];
  for (const def of reg.checks) {
    const hit = await runOne(def, reg, scope);
    if (hit) out.push(hit);
  }
  return out.sort((a, b) =>
    a.severity === b.severity ? b.count - a.count : a.severity === "error" ? -1 : 1,
  );
}
