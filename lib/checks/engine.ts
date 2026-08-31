import { getObjects } from "@/lib/ontology/store";
import { indexObjects, type CheckDef, type OntologyRegistry } from "@/lib/ontology/schema";
import { matchesAll } from "@/lib/ontology/filter";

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
 */

export type CheckHit = {
  id: string;
  label: string;
  severity: "warn" | "error";
  message: string;
  hint?: string;
  object: string;
  objectLabel: string;
  count: number;
  /** 画面に出す代表例（全部出しても読めない）。 */
  examples: { id: string; title: string }[];
};

const MAX_EXAMPLES = 5;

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
): Promise<CheckHit | null> {
  const objDef = indexObjects(reg.objects)[def.object];
  if (!objDef) return null;
  const objs = await getObjects(def.object);
  const order = objDef.attributes.map((a) => a.name);

  const hits = objs.filter((o) => matchesAll(o.attrs, def.when));
  if (hits.length === 0) return null;
  return {
    id: def.id,
    label: def.label,
    severity: def.severity,
    message: def.message,
    hint: def.hint,
    object: def.object,
    objectLabel: objDef.label,
    count: hits.length,
    examples: hits.slice(0, MAX_EXAMPLES).map((o) => ({
      id: o.id,
      title: titleOf(o.id, o.attrs, order),
    })),
  };
}

/** 全ルールを走らせ、当てはまったものだけ返す（重い順）。 */
export async function runChecks(reg: OntologyRegistry): Promise<CheckHit[]> {
  const out: CheckHit[] = [];
  for (const def of reg.checks) {
    const hit = await runOne(def, reg);
    if (hit) out.push(hit);
  }
  return out.sort((a, b) =>
    a.severity === b.severity ? b.count - a.count : a.severity === "error" ? -1 : 1,
  );
}
