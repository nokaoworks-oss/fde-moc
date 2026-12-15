import { getObjects, type StoredObject } from "@/lib/ontology/store";
import { indexObjects, type CheckDef, type OntologyRegistry } from "@/lib/ontology/schema";
import { kindLookup, matchesAll } from "@/lib/ontology/filter";
import { acksFor, fingerprintOf } from "@/lib/checks/acks";

export type CheckHit = {
  id: string;
  label: string;
  severity: "warn" | "error";
  message: string;
  hint?: string;
  object: string;
  objectLabel: string;
  count: number;
  acknowledged: number;
  examples: { id: string; title: string }[];
};

const MAX_EXAMPLES = 5;

export type CheckScope = {
  readable: (type: string) => boolean;
  rows: (type: string, objs: StoredObject[]) => Promise<StoredObject[]>;
};

function titleOf(id: string, attrs: Record<string, unknown>, order: string[]): string {
  for (const a of order) {
    const v = String(attrs[a] ?? "").trim();
    if (v) return `${id}（${v}）`;
  }
  return id;
}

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

  const kindOf = kindLookup(objDef.attributes);
  const hits = objs.filter((o) => matchesAll(o.attrs, def.when, kindOf));
  if (hits.length === 0) return null;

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
